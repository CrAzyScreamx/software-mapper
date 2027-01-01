import { eq, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { builds, jobs, repositories } from './db/schema.ts';
import { testDb } from './db/testing.ts';
import { checkForCommits } from './github/check.ts';
import { copyRepository } from './github/copy.ts';
import { connectFakeApp } from './github/fake.ts';
import { startFakeGitHub } from './github/testing.ts';
import { claim, continueBuild, enqueue, NoRetry, noteCommit, renew, stopBuild } from './jobs/queue.ts';
import { reserve } from './maps/spend.ts';
import { setMonthlyLimit } from './settings/service.ts';
import { startWorker, type Runs } from './worker.ts';

// Real by default, for the first test. The others don't need git, which is slow to start on Windows.
vi.mock('./github/copy.ts', { spy: true });

const db = await testDb();
const github = await startFakeGitHub();
await connectFakeApp(db);

let head = 'a'.repeat(40);
const copyQuickly = () => {
  vi.mocked(copyRepository).mockImplementation((_db, known, _signal, use) =>
    use({
      dir: '/copy',
      commit: head,
      repository: { ...known, defaultBranch: 'main', pushedAt: null },
    }),
  );
};

let id = '';
let stop: (() => Promise<void>) | undefined;

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  copyQuickly();
  await db.delete(repositories);
  const [repository] = await db
    .insert(repositories)
    .values({
      githubId: 1,
      installationId: 5,
      name: 'ada/shop',
      slug: 'shop',
      defaultBranch: 'main',
      status: 'building',
    })
    .returning();
  id = repository?.id ?? '';
  await db.insert(builds).values({ repositoryId: id, kind: 'build', limit: 20 });
  await enqueue(db, id, 'build');
});
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

const repository = async () => (await db.select().from(repositories).where(eq(repositories.id, id)))[0];
const allBuilds = () => db.select().from(builds).orderBy(builds.createdAt);
const setState = (state: 'done' | 'limit' | 'explaining') =>
  db
    .update(builds)
    .set({ state })
    .where(sql`${builds.createdAt} = (select max(created_at) from ${builds})`);
const finishes = () => vi.fn<Runs['build']>(() => setState('done'));
const start = async (runs: Partial<Runs>) => {
  const none = () => Promise.reject(new Error('not expected'));
  ({ stop } = await startWorker(db, { build: none, update: none, ...runs }, 20));
};
const until = (status: string) =>
  vi.waitFor(async () => {
    // The reason of a failed try, because the log is silent here.
    const tries = (await db.select().from(jobs)).map((job) => `${job.status}: ${job.error ?? 'no error'}`);
    expect((await repository())?.status, tries.join()).toBe(status);
  }, 30_000);

test('builds, then updates once for a new commit however often it is reported', async () => {
  vi.mocked(copyRepository).mockReset();
  const build = finishes();
  const update = finishes();
  await start({ build, update });
  await until('ready');
  const first = (await repository())?.mappedCommit;
  expect(build.mock.lastCall?.[0]).toMatchObject({ repositoryId: id, commit: first });

  const next = github.commit('next.ts', '2');
  await Promise.all([noteCommit(db, id, next), noteCommit(db, id, next), checkForCommits(db)]);
  await vi.waitFor(async () => {
    expect(await repository()).toMatchObject({ status: 'ready', mappedCommit: next });
  }, 30_000);
  await noteCommit(db, id, next);
  expect(update).toHaveBeenCalledTimes(1);
  expect(await db.$count(jobs, eq(jobs.status, 'queued'))).toBe(0);
  expect((await allBuilds()).map((one) => one.kind)).toEqual(['build', 'update']);
});

test('a commit pushed during the build is mapped right after it', async () => {
  const update = finishes();
  const build = async () => {
    head = 'b'.repeat(40);
    await noteCommit(db, id, head);
    await setState('done');
  };
  await start({ build, update });
  await vi.waitFor(() => {
    expect(update).toHaveBeenCalledTimes(1);
  }, 30_000);
  await until('ready');
});

test('an unfinished job is given back at shutdown and runs again after a restart', async () => {
  const untilAborted: Runs['build'] = ({ signal }) =>
    new Promise((_, reject) => {
      signal.addEventListener('abort', () => {
        reject(new Error('stopped'));
      });
    });
  const first = vi.fn(untilAborted);
  await start({ build: first });
  await vi.waitFor(() => {
    expect(first).toHaveBeenCalled();
  }, 30_000);
  await stop?.();
  expect((await db.select().from(jobs))[0]).toMatchObject({ status: 'queued', attempts: 0 });

  await start({ build: finishes() });
  await until('ready');
  expect(await allBuilds()).toHaveLength(1);
});

test('a job is taken from a worker that died, and the old worker loses it', async () => {
  const old = await claim(db);
  expect(old).toBeDefined();
  if (old === undefined) return;
  expect(await claim(db)).toBeUndefined();
  await db.update(jobs).set({ leaseUntil: sql`now() - interval '1 second'` });
  expect(await claim(db)).toMatchObject({ id: old.id, attempts: 2 });
  expect(await renew(db, old)).toBe(false);
});

test('two workers never get the same job', async () => {
  const claims = await Promise.all(Array.from({ length: 8 }, () => claim(db)));
  expect(claims.filter((job) => job !== undefined)).toHaveLength(1);
});

test('stop ends the running build, and continue picks up the same one', async () => {
  const build = vi.fn<Runs['build']>(async ({ signal }) => {
    await setState('explaining');
    await new Promise((done) => {
      signal.addEventListener('abort', done);
    });
    // A last write that comes after the stop.
    await setState('explaining');
    signal.throwIfAborted();
  });
  await start({ build });
  await vi.waitFor(() => {
    expect(build).toHaveBeenCalled();
  }, 30_000);
  await stopBuild(db, id);
  await vi.waitFor(async () => {
    expect(build.mock.settledResults[0]?.type).toBe('rejected');
    expect((await allBuilds())[0]?.state).toBe('stopped');
  }, 30_000);
  await expect(stopBuild(db, id)).rejects.toMatchObject({ status: 409 });

  build.mockImplementation(() => setState('done'));
  await continueBuild(db, id);
  await until('ready');
  expect(await allBuilds()).toHaveLength(1);
  await expect(continueBuild(db, id)).rejects.toMatchObject({ status: 409 });
});

test.each([
  ['its own limit allows the same amount again, even with nothing spent', 50, 40],
  ['the monthly limit leaves the limit of the build alone', 0, 20],
])('continuing after %s', async (_, monthly, expected) => {
  await setMonthlyLimit(db, monthly);
  await start({
    build: async () => {
      const [build] = await allBuilds();
      const error = await reserve(db, build?.id ?? '', 20.01 - (monthly === 0 ? 1 : 0));
      await db.update(builds).set({ state: 'limit', error });
    },
  });
  await until('stopped');
  await stop?.();
  await continueBuild(db, id);
  expect((await allBuilds())[0]).toMatchObject({ state: 'queued', limit: expected, spent: 0 });
});

test('an update that GitHub was down for shows why, and starts again by itself', async () => {
  await start({ build: finishes() });
  await until('ready');
  await stop?.();
  vi.mocked(copyRepository).mockReset();
  github.down = true;
  const next = 'c'.repeat(40);
  await noteCommit(db, id, next);
  const update = finishes();
  await start({ update });
  for (const attempts of [1, 2]) {
    await vi.waitFor(async () => {
      expect(await db.select().from(jobs).where(eq(jobs.kind, 'update'))).toMatchObject([
        { status: 'queued', attempts },
      ]);
    }, 30_000);
    // The reason is there while the next try waits.
    expect((await allBuilds())[1]).toMatchObject({
      state: 'queued',
      error: expect.stringContaining('refused') as string,
    });
    await db.update(jobs).set({ runAfter: sql`now()` });
  }
  await until('failed');
  expect((await allBuilds())[1]).toMatchObject({ kind: 'update', state: 'failed' });

  github.down = false;
  head = github.commit('down.ts', '1');
  copyQuickly();
  await db.update(repositories).set({ latestCommit: head });
  await checkForCommits(db);
  expect((await repository())?.status).toBe('failed');
  await db.update(jobs).set({ leaseUntil: sql`now() - interval '11 minutes'` });
  await checkForCommits(db);
  await vi.waitFor(async () => {
    expect(await repository()).toMatchObject({ status: 'ready', mappedCommit: head });
  }, 30_000);
  expect(update).toHaveBeenCalledTimes(1);
  expect(await allBuilds()).toHaveLength(2);
});

test('a failing job is tried three times, then the owner sees why', async () => {
  const build = vi.fn<Runs['build']>(() => Promise.reject(new Error('Claude did not answer.')));
  await start({ build });
  for (const attempts of [1, 2]) {
    await vi.waitFor(async () => {
      expect((await db.select().from(jobs))[0]).toMatchObject({ status: 'queued', attempts });
    }, 30_000);
    expect(await repository()).toMatchObject({ status: 'building', error: null });
    await db.update(jobs).set({ runAfter: sql`now()` });
  }
  await until('failed');
  expect(build).toHaveBeenCalledTimes(3);
  expect((await repository())?.error).toBe('Claude did not answer.');
  expect((await allBuilds())[0]).toMatchObject({ state: 'failed', error: 'Claude did not answer.' });
});

test.each<[string, Error]>([
  ['a run says that trying again is useless', new NoRetry('No use.')],
  ['the repository itself is the reason', new HTTPException(409, { message: 'No use.' })],
])('a job is not tried again when %s', async (_, error) => {
  const build = vi.fn<Runs['build']>(() => Promise.reject(error));
  await start({ build });
  await until('failed');
  expect(build).toHaveBeenCalledTimes(1);
  expect((await repository())?.error).toBe('No use.');
});

test.each([
  ['GitHub is down.', 'GitHub is down.'],
  [null, 'The server stopped three times while working on this.'],
])('after too many tries the owner sees the last known reason: %s', async (error, shown) => {
  await db.update(jobs).set({ attempts: 3, error });
  await start({});
  await until('failed');
  expect((await repository())?.error).toBe(shown);
});
