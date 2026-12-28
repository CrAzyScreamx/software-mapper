import { createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import type { AgentEnv } from './auth/agent-token.ts';
import { printSetupCode } from './auth/setup.ts';
import { githubApp, jobs, owner, repositories, sessions, settings, setup } from './db/schema.ts';
import { testDb } from './db/testing.ts';
import { env } from './env.ts';
import { writeFiles } from './facts/samples/write.ts';
import { connectFakeApp, OWNER, WEBHOOK_SECRET } from './github/fake.ts';
import { startFakeGitHub } from './github/testing.ts';
import { addSpending, getClaudeAccess } from './settings/service.ts';

// These belong to other parts and have their own tests.
vi.mock('./maps/routes.ts', () => ({ mapRoutes: () => new Hono() }));
vi.mock('./maps/estimate.ts', () => ({
  guessCost: (lines: number) => lines / 100,
  estimateBuild: () => Promise.resolve({ lines: 1, cost: 0.5, folders: [{ path: '', lines: 1 }] }),
}));
vi.mock('./lookups/routes.ts', () => ({
  lookupRoutes: () => new Hono(),
  mcpRoutes: () =>
    new Hono<AgentEnv>().post('/:repository', (c) => c.json({ repositoryId: c.get('repositoryId') })),
}));

const db = await testDb();
const github = await startFakeGitHub();
const app = createApp(db);
const API_KEY = 'sk-ant-api03-not-a-real-key-7Q2A';

let cookie = '';
beforeEach(async () => {
  for (const table of [repositories, sessions, owner, githubApp, setup, settings]) await db.delete(table);
  github.account = OWNER.id;
  github.creator = OWNER;
  github.down = false;
  cookie = '';
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.request(`${env.PUBLIC_URL}${path}`, {
    method,
    headers: { origin: env.PUBLIC_URL, 'content-type': 'application/json', cookie, ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}
const json = async (response: Response | Promise<Response>) => (await response).json() as Promise<unknown>;
const cookieOf = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((one) => one.startsWith(`${name}=`))
    ?.split(';')[0] ?? '';

async function signIn(): Promise<Response> {
  const login = await call('GET', '/api/auth/login');
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state') ?? '';
  return call('GET', `/api/auth/callback?code=good&state=${state}`, undefined, {
    cookie: cookieOf(login, 'mapper_state'),
  });
}
async function asOwner(): Promise<void> {
  await connectFakeApp(db);
  cookie = cookieOf(await signIn(), 'mapper_session');
}
async function setupCode(): Promise<string> {
  const lines: string[] = [];
  await printSetupCode(db, (line) => lines.push(line));
  return lines[0]?.replace('Setup code: ', '') ?? '';
}
async function mapShop(): Promise<string> {
  await call('PUT', '/api/settings/claude', { access: 'apiKey', value: API_KEY });
  const { id } = (await json(call('POST', '/api/repositories', { githubId: 1, limit: 5 }))) as { id: string };
  return id;
}

test('from the setup code to a signed-in owner', async () => {
  expect(await json(call('GET', '/api/session'))).toEqual({ state: 'setup' });
  const code = await setupCode();
  expect(code).toMatch(/^([2-9A-HJ-NP-Z]{5}-){3}[2-9A-HJ-NP-Z]{5}$/);

  expect((await call('POST', '/api/setup', { code: 'WRONG' })).status).toBe(403);
  expect((await call('POST', '/api/setup', { code: '' })).status).toBe(403);
  const started = (await json(call('POST', '/api/setup', { code: code.toLowerCase() }))) as Record<
    string,
    string
  >;
  expect(started.postUrl).toBe(`${env.GITHUB_URL}/settings/apps/new?state=${started.state ?? ''}`);
  const manifest: unknown = JSON.parse(started.manifest ?? '');
  expect(manifest).toMatchObject({
    public: false,
    default_permissions: { contents: 'read' },
    default_events: ['push'],
  });
  expect((await call('POST', '/api/setup', { code })).status).toBe(403);

  const wrong = await call('GET', '/api/github/created?code=good&state=guess');
  expect(wrong.headers.get('location')).toMatch(/^\/\?error=/);
  expect(await db.$count(owner)).toBe(0);
  const back = `/api/github/created?code=good&state=${started.state ?? ''}`;
  expect((await call('GET', back)).headers.get('location')).toBe(
    `${env.GITHUB_URL}/apps/software-mapper-test/installations/new`,
  );
  expect((await call('GET', back)).headers.get('location')).toMatch(/^\/\?error=/);
  const [saved] = await db.select().from(githubApp);
  expect(JSON.stringify(saved)).not.toMatch(/PRIVATE KEY|client-secret|webhook-secret/);

  expect(await json(call('GET', '/api/session'))).toEqual({ state: 'signedOut' });
  const signedIn = await signIn();
  expect(signedIn.headers.getSetCookie().join()).toMatch(/mapper_session=[^;]+;.*HttpOnly; SameSite=Lax/);
  cookie = cookieOf(signedIn, 'mapper_session');
  expect(await json(call('GET', '/api/session'))).toEqual({ state: 'signedIn', login: 'ada' });
  expect(await setupCode()).toBe('');

  const old = cookie;
  expect((await call('POST', '/api/auth/signout')).status).toBe(204);
  cookie = old;
  expect((await call('GET', '/api/repositories')).status).toBe(401);
});

test('setup that fails on GitHub makes no owner, and a new code works', async () => {
  github.creator = { ...OWNER, type: 'Organization' };
  const started = (await json(call('POST', '/api/setup', { code: await setupCode() }))) as { state: string };
  const refused = await call('GET', `/api/github/created?code=good&state=${started.state}`);
  expect(refused.headers.get('location')).toContain('organization');
  expect(await db.$count(owner)).toBe(0);
  const lines = vi.mocked(console.log).mock.calls.map((line) => String(line[0]));
  const printed = lines.find((line) => line.startsWith('Setup code: ')) ?? '';
  expect((await call('POST', '/api/setup', { code: printed.replace('Setup code: ', '') })).status).toBe(200);
});

test('refuses every other GitHub account, and a sign-in this browser did not start', async () => {
  await connectFakeApp(db);
  github.account = 8;
  const other = await signIn();
  expect(other.headers.get('location')).toContain('not+the+owner');
  expect(cookieOf(other, 'mapper_session')).toBe('');
  github.account = OWNER.id;
  const foreign = await call('GET', '/api/auth/callback?code=good&state=x', undefined, {
    cookie: 'mapper_state=y',
  });
  expect(foreign.headers.get('location')).toMatch(/^\/\?error=/);
  expect((await call('GET', '/api/auth/callback?code=good')).headers.get('location')).toMatch(/^\/\?error=/);
  expect(await db.$count(sessions)).toBe(0);
});

test.each([
  ['GET', '/api/repositories'],
  ['GET', '/api/repositories/available'],
  ['GET', '/api/settings'],
  ['PUT', '/api/settings/limit'],
  ['DELETE', '/api/repositories/4a0c6f3e-0f0e-4a43-9d0b-3c8a3b2f1d11'],
  ['GET', '/api/anything'],
])('%s %s needs the owner', async (method, path) => {
  await connectFakeApp(db);
  cookie = 'mapper_session=guess';
  expect((await call(method, path)).status).toBe(401);
});

test('changes must come from our own address', async () => {
  await asOwner();
  for (const origin of ['https://evil.example', 'null', '']) {
    const answer = await call('PUT', '/api/settings/limit', { limit: 1 }, { origin });
    expect(answer.status).toBe(403);
  }
  expect((await call('PUT', '/api/settings/limit', { limit: 1 })).status).toBe(200);
});

test('settings keep keys encrypted and show only the ending', async () => {
  await asOwner();
  const month = new Date().toISOString().slice(0, 7);
  expect(await json(call('GET', '/api/settings'))).toEqual({
    claude: { active: null, apiKeyEnding: null, subscriptionUntil: null },
    spending: { month, spent: 0, limit: 50 },
    github: { repositories: 1, installUrl: `${env.GITHUB_URL}/apps/software-mapper-test/installations/new` },
  });
  expect((await call('PUT', '/api/settings/claude/active', { access: 'apiKey' })).status).toBe(409);
  expect((await call('PUT', '/api/settings/claude', { access: 'subscription', value: API_KEY })).status).toBe(
    400,
  );

  const saved = await call('PUT', '/api/settings/claude', { access: 'apiKey', value: API_KEY });
  const text = await saved.text();
  expect(text).toContain('"active":"apiKey","apiKeyEnding":"7Q2A"');
  expect(text + JSON.stringify(await db.select().from(settings))).not.toContain('not-a-real-key');
  expect(await getClaudeAccess(db)).toEqual({ access: 'apiKey', value: API_KEY });

  await Promise.all([addSpending(db, 0.25), addSpending(db, 0.5)]);
  github.down = true;
  expect(await json(call('PUT', '/api/settings/limit', { limit: 30 }))).toMatchObject({
    spending: { spent: 0.75, limit: 30 },
  });
});

test('lists, estimates, maps once and deletes a repository', async () => {
  await asOwner();
  expect(await json(call('GET', '/api/repositories/available'))).toEqual([
    { githubId: 1, name: 'ada/shop', lines: 1, cost: 0.01 },
  ]);
  expect(await json(call('GET', '/api/repositories/available/1/estimate'))).toMatchObject({
    githubId: 1,
    cost: 0.5,
  });
  expect((await call('GET', '/api/repositories/available/2/estimate')).status).toBe(404);

  expect((await call('POST', '/api/repositories', { githubId: 1, limit: 5 })).status).toBe(409);
  const id = await mapShop();
  expect(await db.$count(jobs)).toBe(1);
  expect((await call('POST', '/api/repositories', { githubId: 1, limit: 5 })).status).toBe(409);
  expect(await json(call('GET', '/api/repositories'))).toMatchObject([
    { id, name: 'ada/shop', status: 'building' },
  ]);
  expect(await json(call('GET', '/api/repositories/available'))).toEqual([]);

  expect((await call('DELETE', `/api/repositories/${id}`)).status).toBe(204);
  expect((await call('DELETE', `/api/repositories/${id}`)).status).toBe(404);
  expect(await db.$count(jobs)).toBe(0);
  const bad = await call('DELETE', '/api/repositories/1');
  expect([bad.status, Object.keys((await json(bad)) as object)]).toEqual([400, ['error']]);
});

test('an agent token opens its own repository, until a new one replaces it', async () => {
  await asOwner();
  const id = await mapShop();
  await db.insert(repositories).values({
    githubId: 2,
    installationId: 5,
    name: 'ada/other',
    slug: 'other',
    defaultBranch: 'main',
    status: 'ready',
  });
  const newToken = async () => {
    const { command } = (await json(call('POST', `/api/repositories/${id}/token`))) as { command: string };
    expect(command).toContain(`${env.PUBLIC_URL}/mcp/shop `);
    return /Bearer (smt_[\w-]{43})"/.exec(command)?.[1] ?? '';
  };
  const ask = (slug: string, token: string) =>
    call('POST', `/mcp/${slug}`, {}, { authorization: `Bearer ${token}`, origin: '', cookie: '' });

  const first = await newToken();
  expect(JSON.stringify(await db.select().from(repositories))).not.toContain(first);
  expect(await json(ask('shop', first))).toEqual({ repositoryId: id });
  expect((await ask('other', first)).status).toBe(401);
  expect((await ask('missing', first)).status).toBe(401);
  expect((await call('POST', '/mcp/shop', {})).status).toBe(401);
  const second = await newToken();
  expect((await ask('shop', first)).status).toBe(401);
  expect((await ask('shop', second)).status).toBe(200);
});

test('a push counts only with the right signature over the exact bytes', async () => {
  await connectFakeApp(db);
  await db.insert(repositories).values({
    githubId: 1,
    installationId: 5,
    name: 'ada/shop',
    slug: 'shop',
    defaultBranch: 'main',
    status: 'ready',
    mappedCommit: 'a'.repeat(40),
  });
  const push = (ref: string) =>
    // Odd spacing: reading and writing the JSON again would change the bytes.
    `{ "ref":"${ref}",  "after":"${'b'.repeat(40)}", "deleted":false, "repository":{"id":1,"default_branch":"main"},"note":"é" }`;
  const send = (body: string, signature: string) =>
    call('POST', '/api/github/webhook', body, {
      origin: '',
      'x-github-event': 'push',
      'x-hub-signature-256': signature,
    });
  const signed = (body: string, secret = WEBHOOK_SECRET) =>
    `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  const main = push('refs/heads/main');
  expect((await send(main, '')).status).toBe(401);
  expect((await send(main, signed(main, 'other'))).status).toBe(401);
  expect((await send(`${main} `, signed(main))).status).toBe(401);
  expect((await send(push('refs/heads/side'), signed(push('refs/heads/side')))).status).toBe(204);
  expect(await db.$count(jobs)).toBe(0);

  const huge = push(`refs/heads/${'x'.repeat(2 * 1024 * 1024)}`);
  expect((await send(huge, signed(huge))).status).toBe(413);

  expect((await send(main, signed(main))).status).toBe(204);
  expect((await send(main, signed(main))).status).toBe(204);
  expect(await db.select({ kind: jobs.kind }).from(jobs)).toEqual([{ kind: 'update' }]);
  expect((await db.select().from(repositories))[0]?.status).toBe('stale');
});

test('wrong setup codes have to wait longer each time, and a right one starts again', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const guess = async (code = 'WRONG') => (await call('POST', '/api/setup', { code })).status;
    for (let i = 0; i < 5; i++) expect(await guess()).toBe(403);
    const code = await setupCode();
    // Even the right one waits, or guessing would go on unseen.
    expect(await guess(code)).toBe(429);
    vi.advanceTimersByTime(2000);
    expect(await guess()).toBe(403);
    vi.advanceTimersByTime(2000);
    expect(await guess()).toBe(429);
    vi.advanceTimersByTime(2000);
    expect(await guess(code)).toBe(200);
    expect(await guess()).toBe(403);
  } finally {
    vi.useRealTimers();
  }
});

test('serves the web app for its own addresses, under a strict policy', async () => {
  const web = await writeFiles({ 'index.html': '<div id="root">', 'assets/app-1a2b.js': 'start()' });
  const withWeb = createApp(db, web);
  const get = (path: string) => withWeb.request(`${env.PUBLIC_URL}${path}`);
  for (const path of ['/', '/index.html', '/repositories/1/map', '/?error=x']) {
    const page = await get(path);
    expect([page.status, await page.text()]).toEqual([200, '<div id="root">']);
    expect(page.headers.get('content-security-policy')).toBe(
      "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; " +
        `img-src 'self'; font-src 'self' data:; form-action 'self' ${env.GITHUB_URL}; frame-ancestors 'none'; base-uri 'none'`,
    );
  }
  const script = await get('/assets/app-1a2b.js');
  expect(await script.text()).toBe('start()');
  expect(script.headers.get('cache-control')).toContain('immutable');
  expect((await get('/assets/old.js')).status).toBe(404);
  expect((await get('/api/nothing')).status).toBe(401);
  expect((await get('/..%2f..%2fpackage.json')).headers.get('content-type')).not.toContain('json');
});
