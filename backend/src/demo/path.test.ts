import { fileURLToPath } from 'node:url';
import type {
  AvailableRepository,
  Build,
  CodeMap,
  ComponentDetail,
  EstimateAnswer,
  Lookup,
  Repository,
} from 'shared/api';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from '../app.ts';
import { fakeClaude } from '../claude/fake.ts';
import { chunks, components, files, jobs, lookups } from '../db/schema.ts';
import { testDb } from '../db/testing.ts';
import { env } from '../env.ts';
import { writeSample } from '../facts/samples/write.ts';
import { connectFakeApp } from '../github/fake.ts';
import { startFakeGitHub } from '../github/testing.ts';
import { runBuild } from '../maps/build.ts';
import { startWorker, type Runs } from '../worker.ts';
import { DEMO_CLAUDE } from './claude.ts';

// The real search model, kept in the data folder so it is downloaded only once.
env.DATA_DIR = fileURLToPath(new URL('../../data', import.meta.url));
vi.setConfig({ testTimeout: 120_000 });

const SESSION_FILE = 'apps/api/src/auth/session.ts';

const db = await testDb();
const github = await startFakeGitHub(await writeSample('shop'));
await connectFakeApp(db);
const claude = await fakeClaude(DEMO_CLAUDE);
const app = createApp(db);
let cookie = '';
let worker: Awaited<ReturnType<typeof startWorker>>;

const request = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.request(`${env.PUBLIC_URL}${path}`, {
    method,
    headers: { origin: env.PUBLIC_URL, 'content-type': 'application/json', cookie, ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
async function call<Answer>(method: string, path: string, body?: unknown): Promise<Answer> {
  const response = await request(method, `/api${path}`, body);
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return (text === '' ? undefined : JSON.parse(text)) as Answer;
}
const cookieOf = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((one) => one.startsWith(`${name}=`))
    ?.split(';')[0] ?? '';
const waitFor = <Found>(check: () => Promise<Found>) => vi.waitFor(check, { timeout: 60_000, interval: 50 });
const explained = async () =>
  (await claude.calls()).map(({ input }) => /^component: (.*)$/m.exec(input)?.[1] ?? 'grouping');

beforeAll(async () => {
  const slowly = { ...claude.command, env: { ...claude.command.env, DEMO_DELAY: '300' } };
  const run: Runs['build'] = (input) => runBuild({ ...input, claude: slowly });
  worker = await startWorker(db, { build: run, update: run }, 50);
});
afterAll(() => worker.stop());

test('the whole path, from sign-in to delete', async () => {
  const login = await request('GET', '/api/auth/login');
  const state = new URL(login.headers.get('location') ?? '').searchParams.get('state') ?? '';
  cookie = cookieOf(login, 'mapper_state');
  cookie = cookieOf(await request('GET', `/api/auth/callback?code=good&state=${state}`), 'mapper_session');
  await call('PUT', '/settings/claude', { access: 'apiKey', value: 'sk-ant-api03-not-a-real-key' });

  const [available] = await call<AvailableRepository[]>('GET', '/repositories/available');
  const cost = await waitFor(async () => {
    const answer = await call<EstimateAnswer>('GET', '/repositories/available/1/estimate');
    if (answer.state === 'counting') throw new Error('Still counting.');
    return answer.estimate.cost;
  });
  expect(available).toMatchObject({ githubId: 1, name: 'ada/shop' });
  expect(cost).toBeGreaterThan(0);

  // Build, stop halfway, continue.
  const { id } = await call<Repository>('POST', '/repositories', { githubId: 1, limit: 5 });
  const at = `/repositories/${id}`;
  const readBuild = () => call<Build>('GET', `${at}/build`);
  const status = async () => (await call<CodeMap>('GET', `${at}/map`)).repository.status;
  await waitFor(async () => {
    expect((await readBuild()).map.components.some((one) => one.state === 'done')).toBe(true);
  });
  expect(await call<Build>('POST', `${at}/build/stop`)).toMatchObject({ state: 'stopped' });
  const halfway = await waitFor(async () => {
    const build = await readBuild();
    expect(build.map.components.every((one) => one.state !== 'explaining')).toBe(true);
    return build;
  });
  expect(halfway.state).toBe('stopped');
  expect(halfway.map.components.some((one) => one.state === 'waiting')).toBe(true);
  expect(await status()).toBe('stopped');
  const finished = halfway.map.components.filter((one) => one.state === 'done').length;
  expect(await call<Repository[]>('GET', '/repositories')).toMatchObject([
    { size: { parts: halfway.map.components.length, partsDone: finished } },
  ]);

  await call('POST', `${at}/build/continue`);
  await waitFor(async () => {
    expect(await status()).toBe('ready');
  });
  const done = await readBuild();
  expect(done).toMatchObject({ state: 'done', percent: 100 });
  // Nothing was asked, and so paid, twice.
  const asked = await explained();
  expect([...asked].sort()).toEqual(['grouping', ...done.map.components.map((one) => one.name)].sort());

  // The owner's words, then a push that changes the code under them.
  const auth = done.map.components.find((one) => one.name === 'Auth')?.id ?? '';
  const readAuth = () => call<ComponentDetail>('GET', `${at}/components/${auth}`);
  await call('PUT', `${at}/components/${auth}/explanation`, {
    text: 'Sessions end after a pelican lands.',
    version: (await readAuth()).explanation.version,
  });
  github.commit(SESSION_FILE, `${github.read(SESSION_FILE)}\nexport function renewSession() {}\n`);
  const push = github.pushOf();
  const deliver = async () => (await request('POST', '/api/github/webhook', push.body, push.headers)).status;
  expect([await deliver(), await deliver()]).toEqual([204, 204]);
  expect(await status()).toBe('stale');
  await waitFor(async () => {
    expect(await status()).toBe('ready');
  });
  expect((await explained()).slice(asked.length)).toEqual(['Auth']);
  const { explanation, files: authFiles } = await readAuth();
  expect(explanation).toMatchObject({
    text: 'Sessions end after a pelican lands.',
    writtenBy: 'owner',
    suggestion: expect.stringContaining('renewSession') as string,
  });
  expect(authFiles.map((file) => file.path)).toContain(SESSION_FILE);

  // An agent's question, answered with the owner's words and the new code.
  const { command } = await call<{ command: string }>('POST', `${at}/token`);
  const parts = done.map.components.length;
  const lines = done.map.components.reduce((sum, one) => sum + one.lines, 0);
  const [listed] = await call<Repository[]>('GET', '/repositories');
  expect(listed).toMatchObject({ id, hasAgentToken: true, size: { parts, partsDone: parts } });
  // The push above added a few lines.
  expect(listed?.size?.lines).toBeGreaterThan(lines);
  const [, address = '', token = ''] = /(\/mcp\/\S+) .*Bearer ([^"]+)/.exec(command) ?? [];
  const ask = (question: string) =>
    request(
      'POST',
      address,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'lookup', arguments: { question } },
      },
      {
        authorization: `Bearer ${token}`,
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-06-18',
        cookie: '',
        origin: '',
      },
    );
  const answer = await (await ask('renewSession')).text();
  expect(answer).toContain('Component: Auth');
  expect(answer).toContain('pelican');
  expect(answer).toContain(SESSION_FILE);
  expect(await call<Lookup[]>('GET', `${at}/lookups`)).toMatchObject([
    { question: 'renewSession', answer: { componentId: auth } },
  ]);

  await call('DELETE', at);
  expect((await ask('renewSession')).status).toBe(401);
  for (const table of [files, components, chunks, lookups, jobs]) expect(await db.$count(table)).toBe(0);
  expect(await call<AvailableRepository[]>('GET', '/repositories/available')).toHaveLength(1);
});
