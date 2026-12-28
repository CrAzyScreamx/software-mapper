import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { startSetup, printSetupCode } from './auth/setup.ts';
import { encrypt } from './db/encryption.ts';
import { builds, components, githubApp, repositories, systems } from './db/schema.ts';
import { testDb } from './db/testing.ts';
import { env } from './env.ts';
import { copyRepository } from './github/copy.ts';
import { connectFakeApp } from './github/fake.ts';
import { enqueue } from './jobs/queue.ts';
import { startServer } from './server.ts';

vi.mock('./github/copy.ts', { spy: true });
// A starting server removes all copies in its folder, and other test files are making theirs at the same time.
vi.hoisted(() => {
  process.env.DATA_DIR = `${process.env.DATA_DIR ?? ''}-server-test`;
});

const db = await testDb();
const none = () => Promise.resolve();
async function freePort(): Promise<number> {
  const taken = createServer();
  await new Promise<void>((done) => taken.listen(0, '127.0.0.1', done));
  const { port } = taken.address() as AddressInfo;
  await new Promise((done) => taken.close(done));
  return port;
}

test('a second server on the same port leaves the copies and the setup code of the first alone', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const first = createServer();
  await new Promise<void>((done) => first.listen(0, '127.0.0.1', done));
  const { port } = first.address() as AddressInfo;
  const copy = join(env.DATA_DIR, 'copies', 'copy-first');
  await mkdir(copy, { recursive: true });
  const lines: string[] = [];
  await printSetupCode(db, (line) => lines.push(line));

  await expect(startServer(db, { build: none, update: none }, port, '127.0.0.1')).rejects.toThrow(
    'EADDRINUSE',
  );
  expect(existsSync(copy)).toBe(true);
  expect(await startSetup(db, lines[0]?.replace('Setup code: ', '') ?? '')).toHaveProperty('state');

  await new Promise((done) => first.close(done));
  // Money that a crashed server had set aside for a call.
  const [repository] = await db
    .insert(repositories)
    .values({
      githubId: 1,
      installationId: 5,
      name: 'ada/shop',
      slug: 'shop',
      defaultBranch: 'main',
      status: 'stopped',
    })
    .returning();
  await db
    .insert(builds)
    .values({ repositoryId: repository?.id ?? '', kind: 'build', state: 'stopped', limit: 5, reserved: 2 });
  const [system] = await db
    .insert(systems)
    .values({ repositoryId: repository?.id ?? '', name: 'Shop', position: 0 })
    .returning();
  await db.insert(components).values({
    repositoryId: repository?.id ?? '',
    systemId: system?.id ?? '',
    name: 'Cart',
    state: 'explaining',
    position: 0,
  });
  const server = await startServer(db, { build: none, update: none }, port, '127.0.0.1');
  expect(existsSync(copy)).toBe(false);
  expect((await fetch(`http://127.0.0.1:${port}/api/session`)).status).toBe(200);
  expect(await db.select().from(builds)).toMatchObject([{ reserved: 0, spent: 2 }]);
  // The part whose call was cut off is not being explained any more.
  expect(await db.select().from(components)).toMatchObject([{ state: 'waiting' }]);
  await server.stop();
});

test('a new server can start only once the last calls of the old one have ended', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const [repository] = await db.select().from(repositories);
  await db.update(builds).set({ state: 'queued' });
  await enqueue(db, repository?.id ?? '', 'build');
  vi.mocked(copyRepository).mockImplementation((_db, known, _signal, use) =>
    use({
      dir: '/copy',
      commit: 'a'.repeat(40),
      repository: { ...known, defaultBranch: 'main', pushedAt: null },
    }),
  );
  let endCall: () => void = () => undefined;
  const build = vi.fn(() => new Promise<void>((done) => (endCall = done)));
  const port = await freePort();
  const old = await startServer(db, { build, update: none }, port, '127.0.0.1');
  await vi.waitFor(() => {
    expect(build).toHaveBeenCalled();
  }, 10_000);
  const stopped = old.stop();
  await expect(startServer(db, { build: none, update: none }, port, '127.0.0.1')).rejects.toThrow(
    'EADDRINUSE',
  );
  endCall();
  await stopped;
  const next = await startServer(db, { build: none, update: none }, port, '127.0.0.1');
  await next.stop();
});

test('a server with another key than the one its secrets were stored with does not start', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await connectFakeApp(db);
  await db.update(githubApp).set({ privateKeyEncrypted: encrypt('key', 'other') });
  await expect(startServer(db, { build: none, update: none }, await freePort(), '127.0.0.1')).rejects.toThrow(
    'Was ENCRYPTION_KEY changed?',
  );
});

test.each([
  ['a wrong password', 'mapper:wrong@', /DATABASE_URL.*: password authentication failed/],
  ['a database that is not there', 'mapper:mapper@127.0.0.1:1/x?', /DATABASE_URL.*: .*ECONNREFUSED/],
])('the program says in one line that it could not start because of %s', (_, login, expected) => {
  const url = env.DATABASE_URL.replace('mapper:mapper@', login);
  const { status, stderr } = spawnSync(process.execPath, ['src/index.ts'], {
    env: { ...process.env, DATABASE_URL: url, PUBLIC_URL: env.PUBLIC_URL },
    encoding: 'utf8',
  });
  expect(status).toBe(1);
  expect(stderr.trim()).toMatch(expected);
  expect(stderr.trim().split('\n')).toHaveLength(1);
});
