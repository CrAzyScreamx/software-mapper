import { and, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { builds, jobs, repositories } from '../db/schema.ts';

export type Job = typeof jobs.$inferSelect;
type Build = typeof builds.$inferSelect;
type Connection = Pick<Db, 'select' | 'insert' | 'update'>;

const MAX_ATTEMPTS = 3;
const LEASE = sql`now() + interval '2 minutes'`;
const ACTIVE: Build['state'][] = ['reading', 'grouping', 'explaining'];

export const isActive = (build: Build): boolean => ACTIVE.includes(build.state);

export async function newestBuild(db: Connection, repositoryId: string): Promise<Build | undefined> {
  const [build] = await db
    .select()
    .from(builds)
    .where(eq(builds.repositoryId, repositoryId))
    .orderBy(desc(builds.createdAt))
    .limit(1);
  return build;
}

/** Does nothing if the repository already has a waiting job, since that one will copy the newest code. */
export async function enqueue(db: Connection, repositoryId: string, kind: Job['kind']): Promise<void> {
  await db.insert(jobs).values({ repositoryId, kind }).onConflictDoNothing();
}

/** Records the newest commit on the main branch, and updates the map if it is a new one. */
export async function noteCommit(db: Db, repositoryId: string, commit: string): Promise<void> {
  await db.transaction(async (tx) => {
    // The row lock makes a webhook and the 15-minute check wait for each other.
    const [repository] = await tx
      .select()
      .from(repositories)
      .where(eq(repositories.id, repositoryId))
      .for('update');
    if (repository === undefined || repository.latestCommit === commit) return;
    // A first build that isn't finished has no map to update; the worker compares commits when it ends.
    const update = repository.mappedCommit !== null && repository.mappedCommit !== commit;
    await tx
      .update(repositories)
      .set({ latestCommit: commit, ...(update && repository.status === 'ready' ? { status: 'stale' } : {}) })
      .where(eq(repositories.id, repositoryId));
    if (update) await enqueue(tx, repositoryId, 'update');
  });
}

export async function stopBuild(db: Db, repositoryId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const stopped = await tx
      .update(jobs)
      .set({ status: 'cancelled' })
      .where(and(eq(jobs.repositoryId, repositoryId), inArray(jobs.status, ['queued', 'running'])))
      .returning({ id: jobs.id });
    if (stopped.length === 0) throw new HTTPException(409, { message: 'Nothing is being built right now.' });
    await markStopped(tx, repositoryId);
    await tx.update(repositories).set({ status: 'stopped' }).where(eq(repositories.id, repositoryId));
  });
}

async function markStopped(db: Connection, repositoryId: string): Promise<void> {
  await db
    .update(builds)
    .set({ state: 'stopped', minutesLeft: null, finishedAt: sql`now()` })
    .where(and(eq(builds.repositoryId, repositoryId), inArray(builds.state, ACTIVE)));
}

export async function continueBuild(db: Db, repositoryId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [repository] = await tx
      .select()
      .from(repositories)
      .where(eq(repositories.id, repositoryId))
      .for('update');
    if (repository === undefined) throw new HTTPException(404, { message: 'This repository has no map.' });
    const build = await newestBuild(tx, repositoryId);
    const waiting = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.repositoryId, repositoryId), eq(jobs.status, 'queued')));
    if (build === undefined || waiting.length > 0 || !['stopped', 'limit', 'failed'].includes(build.state)) {
      if (repository.status !== 'stopped' || waiting.length > 0 || build?.state !== 'done')
        throw new HTTPException(409, { message: 'There is no stopped build to continue.' });
      // Stopped before the update had a row of its own, or in the moment the build finished.
      if (repository.mappedCommit !== null) {
        await tx
          .update(repositories)
          .set({ status: 'stale', error: null })
          .where(eq(repositories.id, repositoryId));
        await enqueue(tx, repositoryId, 'update');
        return;
      }
    }
    await tx
      .update(builds)
      .set({
        state: 'reading',
        error: null,
        finishedAt: null,
        // Continuing allows the same amount again. Not after the monthly limit or Claude's own: more room in this
        // build doesn't help there, and would add up with each try. The words come from reserve() in maps/spend.ts.
        ...(build.state === 'limit' && build.error?.endsWith('for this build.')
          ? { limit: sql`${builds.limit} + ${repository.buildLimit}` }
          : {}),
      })
      .where(eq(builds.id, build.id));
    await tx
      .update(repositories)
      .set({ status: build.kind === 'build' ? 'building' : 'stale', error: null })
      .where(eq(repositories.id, repositoryId));
    await enqueue(tx, repositoryId, build.kind);
  });
}

// ---- For the worker

/** At start: this is the only server, so jobs still marked as running lost their worker. */
export async function releaseAll(db: Db): Promise<void> {
  await db
    .update(jobs)
    .set({ leaseUntil: sql`now()` })
    .where(eq(jobs.status, 'running'));
}

/**
 * Takes the next job, or one whose worker died.
 * ponytail: one job at a time for the whole server, so builds can't pass the monthly limit together.
 * To run several, reserve money across builds first, then count running jobs per repository here.
 */
export async function claim(db: Db): Promise<Job | undefined> {
  const busy = sql`exists (select 1 from ${jobs} r where r.status = 'running' and r.lease_until > now())`;
  const next = db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        sql`not ${busy}`,
        or(
          and(eq(jobs.status, 'running'), lt(jobs.leaseUntil, sql`now()`)),
          and(
            eq(jobs.status, 'queued'),
            sql`${jobs.runAfter} <= now()`,
            sql`not exists (select 1 from ${jobs} r where r.status = 'running' and r.repository_id = ${jobs.repositoryId})`,
          ),
        ),
      ),
    )
    .orderBy(sql`${jobs.status} = 'running' desc`, jobs.createdAt)
    .limit(1)
    .for('update', { skipLocked: true });
  const [job] = await db
    .update(jobs)
    .set({
      status: 'running',
      claim: sql`gen_random_uuid()`,
      attempts: sql`${jobs.attempts} + 1`,
      leaseUntil: LEASE,
    })
    .where(eq(jobs.id, sql`(${next})`))
    .returning();
  return job;
}

const mine = (job: Job) =>
  and(eq(jobs.id, job.id), eq(jobs.status, 'running'), eq(jobs.claim, job.claim ?? ''));

/** False when the job was stopped, deleted or taken by another worker. */
export async function renew(db: Db, job: Job): Promise<boolean> {
  const rows = await db.update(jobs).set({ leaseUntil: LEASE }).where(mine(job)).returning({ id: jobs.id });
  return rows.length > 0;
}

/** Closes a job whose build ended by itself: finished, or at a limit. `skipped`: there was nothing to build. */
export async function finish(db: Db, job: Job, commit: string, skipped: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [repository] = await tx
      .select()
      .from(repositories)
      .where(eq(repositories.id, job.repositoryId))
      .for('update');
    const owned = await tx.update(jobs).set({ status: 'done' }).where(mine(job)).returning({ id: jobs.id });
    if (repository === undefined || owned.length === 0) return;

    const build = await newestBuild(tx, job.repositoryId);
    if (!skipped && (build === undefined || isActive(build) || build.state === 'failed'))
      throw new Error('The build ended without a result.');
    if (!skipped && build?.state !== 'done') {
      await tx.update(repositories).set({ status: 'stopped' }).where(eq(repositories.id, repository.id));
      return;
    }
    // A commit seen while this one was being mapped. If it's really an older one, that update finds nothing to do.
    const behind = !skipped && repository.latestCommit !== null && repository.latestCommit !== commit;
    if (behind) await enqueue(tx, repository.id, 'update');
    const [waiting] = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.repositoryId, repository.id), eq(jobs.status, 'queued')));
    await tx
      .update(repositories)
      .set({
        status: waiting === undefined ? 'ready' : 'stale',
        error: null,
        mappedCommit: commit,
        ...(skipped ? {} : { mappedAt: sql`now()` }),
        ...(waiting === undefined ? { latestCommit: commit } : {}),
      })
      .where(eq(repositories.id, repository.id));
  });
}

async function requeue(
  db: Connection,
  job: Job,
  change: Partial<typeof jobs.$inferInsert> | object,
): Promise<boolean> {
  const [other] = await db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(eq(jobs.repositoryId, job.repositoryId), eq(jobs.status, 'queued'), ne(jobs.id, job.id)));
  const rows = await db
    .update(jobs)
    // With another job already waiting, that one does the work of both.
    .set({ ...change, status: other === undefined ? 'queued' : 'cancelled' })
    .where(mine(job))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

/** Gives the job back at shutdown. It doesn't count as a failed attempt. */
export async function release(db: Db, job: Job): Promise<void> {
  await db.transaction((tx) => requeue(tx, job, { attempts: job.attempts - 1 }));
}

/** Tries again after 30 seconds, then 2 minutes, then gives up. `message` is shown to the owner. */
export async function fail(db: Db, job: Job, message: string): Promise<void> {
  await db.transaction(async (tx) => {
    if (job.attempts < MAX_ATTEMPTS) {
      const wait = 30 * 4 ** (job.attempts - 1);
      await requeue(tx, job, { error: message, runAfter: sql`now() + make_interval(secs => ${wait})` });
      return;
    }
    const rows = await tx.update(jobs).set({ status: 'failed', error: message }).where(mine(job)).returning();
    if (rows.length === 0) return;
    const build = await newestBuild(tx, job.repositoryId);
    if (build !== undefined && isActive(build))
      await tx
        .update(builds)
        .set({ state: 'failed', error: message, minutesLeft: null, finishedAt: sql`now()` })
        .where(eq(builds.id, build.id));
    await tx
      .update(repositories)
      .set({ status: 'failed', error: message })
      .where(eq(repositories.id, job.repositoryId));
  });
}

/** After a stop, the build may have written its state once more before it noticed. */
export async function settleStopped(db: Db, job: Job): Promise<void> {
  await db.transaction(async (tx) => {
    const [repository] = await tx
      .select({ status: repositories.status })
      .from(repositories)
      .where(eq(repositories.id, job.repositoryId))
      .for('update');
    if (repository?.status === 'stopped') await markStopped(tx, job.repositoryId);
  });
}

/**
 * Makes the row the build writes to: an update gets its own, unless an earlier one is still going.
 * False when there is nothing to build, or the job was stopped.
 */
export async function prepareBuild(db: Db, job: Job, commit: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [repository] = await tx
      .select()
      .from(repositories)
      .where(eq(repositories.id, job.repositoryId))
      .for('update');
    const [owned] = await tx.select({ id: jobs.id }).from(jobs).where(mine(job));
    if (repository === undefined || owned === undefined) return false;
    const build = await newestBuild(tx, job.repositoryId);
    if (build === undefined) throw new Error('This repository has no build to run.');
    // After an update that didn't finish, the map is a mix of two commits, so equal commits prove nothing.
    if (repository.mappedCommit === commit && build.state === 'done') return false;
    await tx
      .update(repositories)
      .set({ status: job.kind === 'build' ? 'building' : 'stale', error: null })
      .where(eq(repositories.id, repository.id));
    if (job.kind === 'update' && !(build.kind === 'update' && isActive(build)))
      await tx
        .insert(builds)
        .values({ repositoryId: repository.id, kind: 'update', commit, limit: repository.buildLimit });
    return true;
  });
}
