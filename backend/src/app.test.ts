import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import type { EstimateAnswer, Settings } from 'shared/api';
import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './app.ts';
import type { AgentEnv } from './auth/agent-token.ts';
import { printSetupCode } from './auth/setup.ts';
import { builds, githubApp, jobs, owner, repositories, sessions, settings, setup } from './db/schema.ts';
import { testDb } from './db/testing.ts';
import { env } from './env.ts';
import { writeFiles } from './facts/samples/write.ts';
import { isPublic } from './github/app.ts';
import { connectFakeApp, OWNER, WEBHOOK_SECRET } from './github/fake.ts';
import { startFakeGitHub } from './github/testing.ts';
import { settle } from './maps/spend.ts';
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
  github.blocked = [];
  github.elsewhere = [];
  github.memberships = [];
  github.public = true;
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
    public: true,
    default_permissions: { contents: 'read' },
    default_events: ['push'],
  });
  expect((await call('POST', '/api/setup', { code })).status).toBe(403);

  const wrong = await call('GET', '/api/github/created?code=good&state=guess');
  expect(wrong.headers.get('location')).toBe('/?error=setupEnded');
  expect(await db.$count(owner)).toBe(0);
  const back = `/api/github/created?code=good&state=${started.state ?? ''}`;
  expect((await call('GET', back)).headers.get('location')).toBe(
    `${env.GITHUB_URL}/apps/software-mapper-test/installations/new`,
  );
  expect((await call('GET', back)).headers.get('location')).toBe('/?error=setupEnded');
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
  expect(refused.headers.get('location')).toBe('/?error=organization');
  expect(await db.$count(owner)).toBe(0);
  const lines = vi.mocked(console.log).mock.calls.map((line) => String(line[0]));
  const printed = lines.find((line) => line.startsWith('Setup code: ')) ?? '';
  expect((await call('POST', '/api/setup', { code: printed.replace('Setup code: ', '') })).status).toBe(200);
});

test('refuses every other GitHub account, and a sign-in this browser did not start', async () => {
  await connectFakeApp(db);
  github.account = 8;
  const other = await signIn();
  expect(other.headers.get('location')).toBe('/?error=notOwner');
  expect(cookieOf(other, 'mapper_session')).toBe('');
  github.account = OWNER.id;
  const foreign = await call('GET', '/api/auth/callback?code=good&state=x', undefined, {
    cookie: 'mapper_state=y',
  });
  expect(foreign.headers.get('location')).toBe('/?error=signInEnded');
  expect((await call('GET', '/api/auth/callback?code=good')).headers.get('location')).toBe(
    '/?error=signInEnded',
  );
  const login = await call('GET', '/api/auth/login');
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state') ?? '';
  github.down = true;
  const down = await call('GET', `/api/auth/callback?code=good&state=${state}`, undefined, {
    cookie: cookieOf(login, 'mapper_state'),
  });
  expect(down.headers.get('location')).toBe('/?error=github');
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
    claude: { active: null, apiKeyEnding: null, subscriptionUntil: null, weeklyUse: null },
    spending: { month, spent: 0, limit: 20 },
    github: {
      repositories: 1,
      accounts: ['ada'],
      installUrl: `${env.GITHUB_URL}/apps/software-mapper-test/installations/new`,
      visibilityUrl: null,
      organizations: [],
    },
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

test('reads organizations the owner can open, and nothing of others who install the app', async () => {
  const team = { installation: 6, id: 20, type: 'Organization', repository: 'team/site', open: true };
  github.elsewhere = [
    team,
    { installation: 7, id: 21, type: 'Organization', repository: 'strangers/trap', open: false },
    // The owner works on a repository of this person, which doesn't make the account the owner's.
    { installation: 8, id: 22, type: 'User', repository: 'mallory/trap', open: true },
  ];
  const accounts = async () => ((await json(call('GET', '/api/settings'))) as Settings).github.accounts;
  await asOwner();
  expect(await accounts()).toEqual(['ada', 'team']);
  expect((await call('POST', '/api/repositories', { githubId: 1021, limit: 5 })).status).not.toBeLessThan(
    400,
  );

  // Left the organization: gone at the next sign-in.
  github.elsewhere = [{ ...team, open: false }];
  cookie = cookieOf(await signIn(), 'mapper_session');
  expect(await accounts()).toEqual(['ada']);
});

test('offers the organizations of the owner, and says when the app is still private', async () => {
  github.memberships = [
    { role: 'member', organization: { id: 23, login: 'work' } },
    { role: 'admin', organization: { id: 20, login: 'team' } },
  ];
  github.elsewhere = [{ installation: 6, id: 20, type: 'Organization', repository: 'team/site', open: true }];
  await asOwner();
  const install = `${env.GITHUB_URL}/apps/software-mapper-test/installations/new/permissions?suggested_target_id=`;
  const read = async () => ((await json(call('GET', '/api/settings'))) as Settings).github;
  expect(await read()).toMatchObject({
    visibilityUrl: null,
    organizations: [
      { name: 'team', admin: true, connected: true, installUrl: `${install}20` },
      { name: 'work', admin: false, connected: false, installUrl: `${install}23` },
    ],
  });
  github.public = false;
  expect((await read()).visibilityUrl).toBe(`${env.GITHUB_URL}/settings/apps/software-mapper-test/advanced`);
});

test('lists, estimates, maps once and deletes a repository', async () => {
  await asOwner();
  expect(await json(call('GET', '/api/repositories/available'))).toEqual([
    { githubId: 1, name: 'ada/shop', lines: 1, cost: 0.01 },
  ]);
  await vi.waitFor(async () => {
    const answer = await json(call('GET', '/api/repositories/available/1/estimate'));
    expect(answer as EstimateAnswer).toMatchObject({ state: 'ready', estimate: { githubId: 1, cost: 0.5 } });
  }, 10_000);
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

test('money held for calls under way stays in the month when their map is deleted', async () => {
  await asOwner();
  const id = await mapShop();
  await db.update(builds).set({ reserved: 0.33 });
  const [build] = await db.select().from(builds);
  const spent = async () => ((await json(call('GET', '/api/settings'))) as Settings).spending.spent;
  const before = await spent();
  expect((await call('DELETE', `/api/repositories/${id}`)).status).toBe(204);
  expect((await spent()) - before).toBeCloseTo(0.33);
  // The call ends after all, and cost less.
  await db.transaction((tx) => settle(tx, build?.id ?? '', 0.33, 0.1, null));
  expect((await spent()) - before).toBeCloseTo(0.1);
});

test('answers are compressed for browsers', async () => {
  await asOwner();
  const answer = await call('GET', '/api/settings', undefined, { 'accept-encoding': 'gzip' });
  expect(answer.headers.get('content-encoding')).toBe('gzip');
  expect(JSON.parse(gunzipSync(await answer.arrayBuffer()).toString())).toHaveProperty('spending');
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
  const newToken = async (start: string) => {
    const { command } = (await json(call('POST', `/api/repositories/${id}/token`))) as { command: string };
    expect(command.startsWith(start)).toBe(true);
    expect(command).toContain(`${env.PUBLIC_URL}/mcp/shop `);
    return /Bearer (smt_[\w-]{43})"/.exec(command)?.[1] ?? '';
  };
  const ask = (slug: string, token: string) =>
    call('POST', `/mcp/${slug}`, {}, { authorization: `Bearer ${token}`, origin: '', cookie: '' });

  const first = await newToken('claude mcp add ');
  expect(JSON.stringify(await db.select().from(repositories))).not.toContain(first);
  expect(await json(ask('shop', first))).toEqual({ repositoryId: id });
  expect((await ask('other', first)).status).toBe(401);
  expect((await ask('missing', first)).status).toBe(401);
  expect((await call('POST', '/mcp/shop', {})).status).toBe(401);
  const second = await newToken('claude mcp remove software-mapper; claude mcp add ');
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

test('wrong setup codes never keep the owner out', async () => {
  const code = await setupCode();
  for (let i = 0; i < 20; i++) expect((await call('POST', '/api/setup', { code: 'WRONG' })).status).toBe(403);
  expect((await call('POST', '/api/setup', { code })).status).toBe(200);
});

test.each([
  ['mapper.example.com', true],
  ['8.8.8.8', true],
  ['[2001:db8::1]', true],
  ['localhost', false],
  ['app.localhost', false],
  ['mapper.local', false],
  ['nas', false],
  ['127.0.0.1', false],
  ['192.168.1.5', false],
  ['172.20.0.3', false],
  ['10.0.0.1', false],
  ['[::1]', false],
  ['[fd12::1]', false],
])('GitHub can reach %s: %s', (hostname, expected) => {
  expect(isPublic(hostname)).toBe(expected);
});

test('a repository that GitHub blocks is left out, but a list of only those is an error', async () => {
  await asOwner();
  github.blocked = ['ada/blocked'];
  expect(await json(call('GET', '/api/repositories/available'))).toMatchObject([{ name: 'ada/shop' }]);
  github.blocked = ['ada/blocked', 'ada/shop'];
  // The sizes seen a moment ago are remembered per push.
  github.commit('later.ts', '1');
  expect((await call('GET', '/api/repositories/available')).status).toBe(502);
});

test('health needs no sign-in, but a working database', async () => {
  expect((await app.request('/health')).status).toBe(200);
  vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('gone'));
  expect((await app.request('/health')).status).toBe(500);
});

test('wrong values are explained in a whole sentence', async () => {
  await asOwner();
  for (const [method, path, body] of [
    ['PUT', '/api/settings/limit', { limit: 200_000 }],
    ['PUT', '/api/settings/limit', { limit: null }],
    ['PUT', '/api/settings/claude', { access: 'apiKey', value: 'short' }],
    ['POST', '/api/repositories', { githubId: 1, limit: 0.49 }],
  ] as const) {
    const answer = await call(method, path, body);
    expect(answer.status).toBe(400);
    expect(((await json(answer)) as { error: string }).error).toMatch(/^(The|This) [^:]+\.$/);
  }
});

test('settings show the weekly use that a build saw last, for a subscription only', async () => {
  await asOwner();
  const id = await mapShop();
  await db.update(builds).set({ weeklyUse: 0.4 }).where(eq(builds.repositoryId, id));
  const weeklyUse = async () => ((await json(call('GET', '/api/settings'))) as Settings).claude.weeklyUse;
  expect(await weeklyUse()).toBeNull();
  await call('PUT', '/api/settings/claude', {
    access: 'subscription',
    value: 'sk-ant-oat01-not-a-real-token',
  });
  expect(await weeklyUse()).toBe(0.4);
  await db.update(builds).set({ finishedAt: sql`now() - interval '8 days'` });
  expect(await weeklyUse()).toBeNull();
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

test('the frontend container sends the same policy', async () => {
  const policy = (await call('GET', '/api/session')).headers.get('content-security-policy') ?? '';
  const caddyfile = await readFile(new URL('../../frontend/Caddyfile', import.meta.url), 'utf8');
  // The tests use a made-up GitHub.
  const real = policy.replace(env.GITHUB_URL, 'https://github.com');
  expect(caddyfile).toContain(`Content-Security-Policy "${real}"`);
});
