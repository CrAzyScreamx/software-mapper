import * as childProcess from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { repositories } from '../db/schema.ts';
import { testDb } from '../db/testing.ts';
import { copyRepository } from './copy.ts';
import { CLONE_TOKEN, connectFakeApp } from './fake.ts';
import { startFakeGitHub } from './testing.ts';

vi.mock('node:child_process', { spy: true });

const db = await testDb();
const github = await startFakeGitHub();
await connectFakeApp(db);
const shop = { githubId: 1, installationId: 5, name: 'ada/shop' };
const never = new AbortController().signal;

test('copies the newest code with a token for this repository only, then removes the copy', async () => {
  const newest = github.commit('two.ts', 'export const two = 2;\n');
  const login = Buffer.from(`x-access-token:${CLONE_TOKEN}`).toString('base64');
  const log = vi.spyOn(console, 'error');

  const dir = await copyRepository(db, shop, never, (copy) => {
    expect(copy.commit).toBe(newest);
    expect(readdirSync(copy.dir).sort()).toEqual(['index.ts', 'two.ts']);
    for (const file of readdirSync(copy.dir))
      expect(readFileSync(join(copy.dir, file), 'utf8')).not.toContain(login);
    return Promise.resolve(copy.dir);
  });

  expect(existsSync(dir)).toBe(false);
  expect(github.tokenRequests).toEqual([{ permissions: { contents: 'read' }, repository_ids: [1] }]);
  const args = JSON.stringify(vi.mocked(childProcess.spawn).mock.calls.map((call) => call[1]));
  expect(args).toContain('clone');
  expect(args).not.toContain(CLONE_TOKEN);
  expect(args).not.toContain(login);
  expect(log).not.toHaveBeenCalled();
});

test('git writes the token nowhere in its own folder', async () => {
  const real = await vi.importActual<typeof childProcess>('node:child_process');
  let config = '';
  vi.mocked(childProcess.spawn).mockImplementation(((command: string, args: string[], options: object) => {
    // The second git call runs after the clone and before git's folder is removed.
    if (args.includes('rev-parse'))
      config = real.execFileSync('git', ['-C', args[1] ?? '', 'config', '--list', '--local'], {
        encoding: 'utf8',
      });
    return real.spawn(command, args, options);
  }) as typeof childProcess.spawn);
  await copyRepository(db, shop, never, () => Promise.resolve());
  expect(config).toContain('remote.origin.url');
  expect(config).not.toMatch(/ghs_|extraheader|authorization/i);
});

test('removes the copy when the work on it fails, or is stopped halfway', async () => {
  const stopped = new AbortController();
  const dirs: string[] = [];
  const work = (reason: () => void) => (copy: { dir: string }) => {
    dirs.push(copy.dir);
    reason();
    return Promise.reject(new Error('no luck'));
  };
  await expect(copyRepository(db, shop, never, work(vi.fn()))).rejects.toThrow('no luck');
  const stop = () => {
    stopped.abort();
  };
  await expect(copyRepository(db, shop, stopped.signal, work(stop))).rejects.toThrow('no luck');
  expect(dirs.map((dir) => existsSync(dir))).toEqual([false, false]);
  const unused = vi.fn();
  await expect(copyRepository(db, shop, stopped.signal, unused)).rejects.toThrow('aborted');
  expect(unused).not.toHaveBeenCalled();
});

test('finds the app again after it was removed and installed anew', async () => {
  await db.insert(repositories).values({ ...shop, slug: 'shop', defaultBranch: 'main', status: 'ready' });
  github.installation = 6;
  try {
    await copyRepository(db, shop, never, () => Promise.resolve());
    expect(await db.select().from(repositories)).toMatchObject([{ installationId: 6 }]);
  } finally {
    github.installation = 5;
  }
});

test('a repository without commits is refused with a clear reason', async () => {
  const real = await vi.importActual<typeof childProcess>('node:child_process');
  vi.mocked(childProcess.spawn).mockImplementation(((command: string, args: string[], options: object) =>
    real.spawn(
      command,
      args.includes('rev-parse') ? ['rev-parse', '--verify', 'nothing'] : args,
      options,
    )) as typeof childProcess.spawn);
  await expect(copyRepository(db, shop, never, () => Promise.resolve())).rejects.toMatchObject({
    status: 409,
    message: 'This repository has no code yet.',
  });
});

test("the repository's own settings can't make its files larger than what was counted", async () => {
  vi.mocked(childProcess.spawn).mockReset();
  github.commit('.gitattributes', '* text eol=crlf\n');
  const text = await copyRepository(db, shop, never, ({ dir }) =>
    Promise.resolve(readFileSync(join(dir, 'index.ts'), 'utf8')),
  );
  expect(text).toBe('export const one = 1;\n');
});

// Last for this repository, because these replace its main branch.
test.each([
  ['files', 5, 'x'],
  ['bytes', 1, 'x'.repeat(30 * 1024 * 1024)],
  ['empty folders', 6, null],
])('a small push that unpacks to too many %s is refused before it is written', async (_, levels, file) => {
  github.commitTree(levels, file);
  vi.mocked(childProcess.spawn).mockReset();
  const use = vi.fn(() => Promise.resolve());
  await expect(copyRepository(db, shop, never, use)).rejects.toMatchObject({
    status: 409,
    message: expect.stringContaining('too large') as string,
  });
  expect(use).not.toHaveBeenCalled();
  const commands = vi.mocked(childProcess.spawn).mock.calls.map((call) => call[1]);
  expect(commands.some((args) => args.includes('checkout'))).toBe(false);
});

test('refuses another repository that took over the name', async () => {
  const other = copyRepository(db, { ...shop, githubId: 2 }, never, () => Promise.resolve());
  await expect(other).rejects.toThrow('another repository');
});
