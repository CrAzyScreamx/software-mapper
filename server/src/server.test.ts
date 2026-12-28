import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { startSetup, printSetupCode } from './auth/setup.ts';
import { builds, repositories } from './db/schema.ts';
import { testDb } from './db/testing.ts';
import { env } from './env.ts';
import { startServer } from './server.ts';

const db = await testDb();
const none = () => Promise.resolve();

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
  const server = await startServer(db, { build: none, update: none }, port, '127.0.0.1');
  expect(existsSync(copy)).toBe(false);
  expect((await fetch(`http://127.0.0.1:${port}/api/session`)).status).toBe(200);
  expect(await db.select().from(builds)).toMatchObject([{ reserved: 0, spent: 2 }]);
  await server.stop();
});
