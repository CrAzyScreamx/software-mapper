import { setTimeout as sleep } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import { builds, components, jobs, repositories, systems } from '../db/schema.ts';
import { testDb } from '../db/testing.ts';
import {
  beginJob,
  claim,
  continueBuild,
  enqueue,
  fail,
  finish,
  isWaiting,
  noteCommit,
  prepareBuild,
  release,
  stopBuild,
  waitingFor,
  type Job,
} from './queue.ts';

const db = await testDb();
const [A, B, C] = ['a', 'b', 'c'].map((letter) => letter.repeat(40)) as [string, string, string];
let id = '';

/** A finished map of commit A. */
beforeEach(async () => {
  await db.delete(repositories);
  const [repository] = await db
    .insert(repositories)
    .values({
      githubId: 1,
      installationId: 5,
      name: 'ada/shop',
      slug: 'shop',
      defaultBranch: 'main',
      status: 'ready',
      mappedCommit: A,
      latestCommit: A,
      buildLimit: 5,
    })
    .returning();
  id = repository?.id ?? '';
  await db.insert(builds).values({ repositoryId: id, kind: 'build', state: 'done', commit: A, limit: 5 });
});

const repository = async () => (await db.select().from(repositories).where(eq(repositories.id, id)))[0];
const allBuilds = () => db.select().from(builds).orderBy(builds.createdAt);
const queued = () => db.$count(jobs, eq(jobs.status, 'queued'));
async function take(): Promise<Job> {
  await db.update(jobs).set({ runAfter: sql`now()` });
  const job = await claim(db);
  if (job === undefined) throw new Error('There is no job.');
  return job;
}
/** Starts the next job up to where the map would change. */
async function begin(commit: string): Promise<Job> {
  const job = await take();
  await beginJob(db, job);
  await prepareBuild(db, job, commit);
  return job;
}
async function failForGood(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const job = await take();
    await beginJob(db, job);
    await fail(db, job, 'GitHub is down.');
  }
}
const setNewest = (values: Partial<typeof builds.$inferInsert>) =>
  db
    .update(builds)
    .set(values)
    .where(sql`${builds.createdAt} = (select max(created_at) from ${builds})`);
const endedAgo = (minutes: number) =>
  db.update(jobs).set({ leaseUntil: sql`now() - make_interval(mins => ${minutes})` });

test('an update waits from the push until its turn, and again between tries', async () => {
  expect(await isWaiting(db, id)).toBe(false);
  await noteCommit(db, id, B);
  expect(await isWaiting(db, id)).toBe(true);
  const job = await begin(B);
  await noteCommit(db, id, C);
  expect(await isWaiting(db, id)).toBe(false);
  await fail(db, job, 'x');
  expect(await isWaiting(db, id)).toBe(true);
});

test('a waiting job says which other repository it waits for', async () => {
  const [other] = await db
    .insert(repositories)
    .values({
      githubId: 2,
      installationId: 5,
      name: 'ada/other',
      slug: 'other',
      defaultBranch: 'main',
      status: 'building',
    })
    .returning();
  const otherId = other?.id ?? '';
  await enqueue(db, otherId, 'build');
  await take();
  expect(await waitingFor(db, id)).toBeNull();
  await noteCommit(db, id, B);
  expect(await waitingFor(db, id)).toBe('ada/other');
  expect(await waitingFor(db, otherId)).toBeNull();
  // Between two tries it waits for the time, not for the other one.
  await db
    .update(jobs)
    .set({ runAfter: sql`now() + interval '1 minute'` })
    .where(eq(jobs.repositoryId, id));
  expect(await waitingFor(db, id)).toBeNull();
});

test('a job that gets further between its failures is not given up', async () => {
  const [system] = await db
    .insert(systems)
    .values({ repositoryId: id, name: 'Shop', position: 0 })
    .returning();
  const part = {
    repositoryId: id,
    systemId: system?.id ?? '',
    name: 'Part',
    state: 'done',
    position: 0,
  } as const;
  const failOnce = async () => {
    const job = await take();
    await beginJob(db, job);
    await fail(db, job, 'Claude had a problem.');
  };
  await noteCommit(db, id, B);
  for (let i = 0; i < 5; i++) {
    await db.insert(components).values(part);
    await failOnce();
  }
  expect(await queued()).toBe(1);
  await failOnce();
  expect(await queued()).toBe(1);
  await failOnce();
  expect((await repository())?.status).toBe('failed');
});

test('a server that stops right after a build reached its limit gives it no second limit', async () => {
  await noteCommit(db, id, B);
  await begin(B);
  await setNewest({ state: 'limit', spent: 5 });
  await endedAgo(1);
  const job = await take();
  await beginJob(db, job);
  expect(await allBuilds()).toMatchObject([{ kind: 'build' }, { kind: 'update', spent: 5, limit: 5 }]);
});

test('an update that fails before it starts can be continued', async () => {
  await noteCommit(db, id, B);
  await failForGood();
  expect(await repository()).toMatchObject({ status: 'failed', error: 'GitHub is down.' });
  expect((await allBuilds())[1]).toMatchObject({ kind: 'update', state: 'failed', error: 'GitHub is down.' });
  await continueBuild(db, id);
  expect((await allBuilds())[1]).toMatchObject({ state: 'queued', error: null });
  expect(await queued()).toBe(1);
});

test('an update whose server died before it had a build can be continued', async () => {
  await noteCommit(db, id, B);
  for (let i = 0; i < 3; i++) {
    await take();
    await endedAgo(1);
  }
  await fail(db, await take(), 'The server stopped three times.');
  expect((await repository())?.status).toBe('failed');
  await continueBuild(db, id);
  expect(await queued()).toBe(1);
});

test('a failed update is tried again after waits that grow, all within one limit', async () => {
  await noteCommit(db, id, B);
  for (const wait of [10, 20, 40]) {
    await failForGood();
    await setNewest({ spent: 2 });
    await endedAgo(wait - 1);
    await noteCommit(db, id, B);
    expect([wait, await queued()]).toEqual([wait, 0]);
    await endedAgo(wait + 1);
    await noteCommit(db, id, B);
    expect([wait, await queued()]).toEqual([wait, 1]);
  }
  await begin(B);
  expect(await allBuilds()).toMatchObject([{ kind: 'build' }, { kind: 'update', spent: 2, limit: 5 }]);
});

test.each([
  ['new code', C],
  ['the mapped commit, because the map may be a mix', A],
])('a failed update starts again at once for %s', async (_, commit) => {
  await noteCommit(db, id, B);
  await failForGood();
  await noteCommit(db, id, commit);
  expect(await queued()).toBe(1);
  expect((await repository())?.status).toBe('stale');
});

test('after a stop, pushes only record the commit until the owner continues', async () => {
  await noteCommit(db, id, B);
  await begin(B);
  await setNewest({ spent: 4 });
  await stopBuild(db, id);
  await noteCommit(db, id, C);
  expect(await repository()).toMatchObject({ status: 'stopped', latestCommit: C });
  expect(await queued()).toBe(0);
  await continueBuild(db, id);
  await begin(C);
  expect(await allBuilds()).toMatchObject([{ kind: 'build' }, { spent: 4, limit: 5, commit: C }]);
});

test('at a limit, an update that a push had queued already waits for the owner too', async () => {
  await noteCommit(db, id, B);
  const job = await begin(B);
  await noteCommit(db, id, C);
  expect(await queued()).toBe(1);
  await setNewest({ state: 'limit' });
  await finish(db, job, B, false);
  expect((await repository())?.status).toBe('stopped');
  expect(await queued()).toBe(0);
});

test('a job for the commit on the map does nothing and leaves no build', async () => {
  await noteCommit(db, id, B);
  const job = await take();
  await beginJob(db, job);
  expect(await prepareBuild(db, job, A)).toBe(false);
  await finish(db, job, A, true);
  expect((await repository())?.status).toBe('ready');
  expect(await allBuilds()).toHaveLength(1);
});

test('going back to an older commit is mapped, also when a stop came as the update finished', async () => {
  await noteCommit(db, id, B);
  await begin(B);
  await setNewest({ state: 'done' });
  await stopBuild(db, id);
  await continueBuild(db, id);
  const job = await take();
  await beginJob(db, job);
  expect(await prepareBuild(db, job, A)).toBe(true);
});

test.each([
  ['fails', (job: Job) => fail(db, job, 'x')],
  ['is given back', (job: Job) => release(db, job)],
])('a job that %s just as a push queues the next one leaves a single job', async (_, end) => {
  await noteCommit(db, id, B);
  const job = await begin(B);
  let ended: Promise<void> | undefined;
  // What noteCommit does, held open until the other one is on its way.
  await db.transaction(async (tx) => {
    await tx.update(repositories).set({ latestCommit: C }).where(eq(repositories.id, id));
    await enqueue(tx, id, 'update');
    ended = end(job);
    ended.catch(() => undefined);
    await sleep(300);
  });
  await ended;
  expect(await db.select().from(jobs).orderBy(jobs.createdAt)).toMatchObject([
    { status: 'cancelled' },
    { status: 'queued' },
  ]);
});

test('pushes, failures, stops and ends at the same moment never collide', async () => {
  const wrong: unknown[] = [];
  const together = async (...all: Promise<unknown>[]) => {
    for (const one of await Promise.allSettled(all))
      if (one.status === 'rejected' && !(one.reason as { status?: number }).status) wrong.push(one.reason);
  };
  for (let i = 0; i < 15; i++) {
    const commit = i.toString(16).padStart(40, '0');
    await noteCommit(db, id, commit);
    const job = await begin(commit);
    const next = noteCommit(db, id, `f${commit.slice(1)}`);
    if (i % 3 === 0) await together(fail(db, job, 'x'), next);
    else if (i % 3 === 1) await together(release(db, job), next);
    else {
      await setNewest({ state: 'done' });
      await together(stopBuild(db, id), finish(db, job, commit, false), next);
    }
    await db.delete(jobs);
    await db.update(repositories).set({ status: 'ready' });
    await setNewest({ state: 'done' });
  }
  expect(wrong).toEqual([]);
});
