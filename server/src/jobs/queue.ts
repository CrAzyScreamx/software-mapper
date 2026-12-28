import { and, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { builds, components, jobs, repositories } from '../db/schema.ts';

export type Job = typeof jobs.$inferSelect;
type Build = typeof builds.$inferSelect;
type Repository = typeof repositories.$inferSelect;
type Connection = Pick<Db, 'select' | 'insert' | 'update'>;

/** Trying again would end the same way, so the job fails at once. */
export class NoRetry extends Error {}

const MAX_ATTEMPTS = 3;
const LEASE = sql`now() + interval '2 minutes'`;
const ACTIVE: Build['state'][] = ['queued', 'reading', 'grouping', 'explaining', 'indexing'];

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

/** A build or update waits for its turn or its next try. For an update, the newest build can still be the one before. */
export async function isWaiting(db: Connection, repositoryId: string): Promise<boolean> {
  const open = await db
    .select({ status: jobs.status })
    .from(jobs)
    .where(and(eq(jobs.repositoryId, repositoryId), inArray(jobs.status, ['queued', 'running'])));
  return open.length > 0 && open.every((job) => job.status === 'queued');
}

/** Name of the other repository whose job runs now, while a job of this one is due. */
export async function waitingFor(db: Connection, repositoryId: string): Promise<string | null> {
  const due = sql`exists (select 1 from ${jobs} own where own.repository_id = ${repositoryId} and own.status = 'queued' and own.run_after <= now())`;
  const running = await db
    .select({ id: repositories.id, name: repositories.name })
    .from(jobs)
    .innerJoin(repositories, eq(repositories.id, jobs.repositoryId))
    .where(and(eq(jobs.status, 'running'), due));
  if (running.some((one) => one.id === repositoryId)) return null;
  return running[0]?.name ?? null;
}

/**
 * Continuing after the build's own limit allows the same amount again. Not after the monthly limit or Claude's own: more
 * room in this build doesn't help there, and would add up with each try. The words come from reserve() in maps/spend.ts.
 */
export const continueAdds = (
  build: Pick<Build, 'state' | 'error'>,
  repository: Pick<Repository, 'buildLimit'>,
): number =>
  build.state === 'limit' && build.error?.endsWith('for this build.') ? repository.buildLimit : 0;

/**
 * Everything here locks the repository before its jobs and builds. Otherwise two of them can block each other, or both
 * queue a job. This kind of lock lets a running build go on adding rows that point at the repository.
 */
export async function lockRepository(db: Connection, id: string): Promise<Repository | undefined> {
  const [found] = await db.select().from(repositories).where(eq(repositories.id, id)).for('no key update');
  return found;
}

/** Does nothing if the repository already has a waiting job, since that one will copy the newest code. */
export async function enqueue(db: Connection, repositoryId: string, kind: Job['kind']): Promise<void> {
  await db.insert(jobs).values({ repositoryId, kind }).onConflictDoNothing();
}

/**
 * Records the newest commit on the main branch, and updates the map if needed. After a stop or a limit nothing starts
 * until the owner continues. A failed update starts again for new code, or for the same code after a while.
 */
export async function noteCommit(db: Db, repositoryId: string, commit: string): Promise<void> {
  await db.transaction(async (tx) => {
    const repository = await lockRepository(tx, repositoryId);
    if (repository === undefined) return;
    const { status, mappedCommit, latestCommit } = repository;
    // A failed update may have left a mix of two commits, so then even the mapped commit needs one.
    const failed = status === 'failed' && mappedCommit !== null;
    if (latestCommit === commit && !(failed && (await mayRetry(tx, repositoryId)))) return;
    // A first build that isn't finished has no map to update; the worker compares commits when it ends.
    const update = mappedCommit !== null && status !== 'stopped' && (failed || mappedCommit !== commit);
    await tx
      .update(repositories)
      .set({
        latestCommit: commit,
        ...(update && (failed || status === 'ready') ? { status: 'stale', error: null } : {}),
      })
      .where(eq(repositories.id, repositoryId));
    if (update) await enqueue(tx, repositoryId, 'update');
  });
}

/** Waits 10 minutes after the first failed update, then 20, 40 and so on, up to a day. */
async function mayRetry(db: Connection, repositoryId: string): Promise<boolean> {
  const lastDone = sql`(select max(d.created_at) from ${jobs} d where d.repository_id = ${repositoryId} and d.status = 'done')`;
  const [failed] = await db
    .select({
      // The lease was renewed until the job ended, so it tells when that was.
      due: sql<boolean>`coalesce(max(${jobs.leaseUntil}) + least(interval '10 minutes' * power(2, least(count(*), 20) - 1), interval '1 day') <= now(), true)`,
    })
    .from(jobs)
    .where(
      and(
        eq(jobs.repositoryId, repositoryId),
        eq(jobs.status, 'failed'),
        sql`${jobs.createdAt} > coalesce(${lastDone}, '-infinity')`,
      ),
    );
  return failed?.due ?? true;
}

export async function stopBuild(db: Db, repositoryId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockRepository(tx, repositoryId);
    const stopped = await cancelJobs(tx, repositoryId, ['queued', 'running']);
    if (stopped === 0) throw new HTTPException(409, { message: 'Nothing is being built right now.' });
    await markStopped(tx, repositoryId);
    await tx.update(repositories).set({ status: 'stopped' }).where(eq(repositories.id, repositoryId));
  });
}

async function cancelJobs(db: Connection, repositoryId: string, statuses: Job['status'][]): Promise<number> {
  const rows = await db
    .update(jobs)
    .set({ status: 'cancelled' })
    .where(and(eq(jobs.repositoryId, repositoryId), inArray(jobs.status, statuses)))
    .returning({ id: jobs.id });
  return rows.length;
}

async function markStopped(db: Connection, repositoryId: string): Promise<void> {
  await db
    .update(builds)
    .set({ state: 'stopped', minutesLeft: null, finishedAt: sql`now()` })
    .where(and(eq(builds.repositoryId, repositoryId), inArray(builds.state, ACTIVE)));
}

export async function continueBuild(db: Db, repositoryId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const repository = await lockRepository(tx, repositoryId);
    if (repository === undefined) throw new HTTPException(404, { message: 'This repository has no map.' });
    const build = await newestBuild(tx, repositoryId);
    const waiting = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.repositoryId, repositoryId), eq(jobs.status, 'queued')));
    if (build === undefined || waiting.length > 0 || !['stopped', 'limit', 'failed'].includes(build.state)) {
      if (!['stopped', 'failed'].includes(repository.status) || waiting.length > 0 || build?.state !== 'done')
        throw new HTTPException(409, { message: 'There is no stopped build to continue.' });
      // The update ended before it had a row of its own, or was stopped in the moment it finished.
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
        state: 'queued',
        error: null,
        finishedAt: null,
        limit: sql`${builds.limit} + ${continueAdds(build, repository)}`,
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

/** At start: this is the only server, so jobs and parts still marked as under way lost their worker. */
export async function releaseAll(db: Db): Promise<void> {
  await db
    .update(jobs)
    .set({ leaseUntil: sql`now()` })
    .where(eq(jobs.status, 'running'));
  await db.update(components).set({ state: 'waiting' }).where(eq(components.state, 'explaining'));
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
    const repository = await lockRepository(tx, job.repositoryId);
    const owned = await tx.update(jobs).set({ status: 'done' }).where(mine(job)).returning({ id: jobs.id });
    if (repository === undefined || owned.length === 0) return;

    const build = await newestBuild(tx, job.repositoryId);
    if (!skipped && (build === undefined || isActive(build) || build.state === 'failed'))
      throw new Error('The build ended without a result.');
    if (!skipped && build?.state !== 'done') {
      // At a limit. A push may have queued the next update already; that has to wait for the owner too.
      await cancelJobs(tx, repository.id, ['queued']);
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
  error: string | null,
): Promise<void> {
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
  if (rows.length > 0)
    await setActiveBuild(db, job.repositoryId, { state: 'queued', error, minutesLeft: null });
}

/** Changes the newest build, unless it has ended. */
async function setActiveBuild(
  db: Connection,
  repositoryId: string,
  values: Partial<typeof builds.$inferInsert>,
): Promise<void> {
  const build = await newestBuild(db, repositoryId);
  if (build !== undefined && isActive(build))
    await db.update(builds).set(values).where(eq(builds.id, build.id));
}

/** Gives the job back at shutdown. It doesn't count as a failed attempt. */
export async function release(db: Db, job: Job): Promise<void> {
  await db.transaction(async (tx) => {
    await lockRepository(tx, job.repositoryId);
    await requeue(tx, job, { attempts: job.attempts - 1 }, null);
  });
}

/**
 * Tries again after 30 seconds, then 2 minutes, then gives up. It counts from the start when more parts are explained
 * than at the last failure, since long builds meet more short faults. `message` is shown to the owner.
 */
export async function fail(db: Db, job: Job, message: string, final = false): Promise<void> {
  await db.transaction(async (tx) => {
    await lockRepository(tx, job.repositoryId);
    const partsDone = await tx.$count(
      components,
      and(eq(components.repositoryId, job.repositoryId), eq(components.state, 'done')),
    );
    const attempts = partsDone > job.partsDone ? 1 : job.attempts;
    if (!final && attempts < MAX_ATTEMPTS) {
      const wait = 30 * 4 ** (attempts - 1);
      const runAfter = sql`now() + make_interval(secs => ${wait})`;
      await requeue(tx, job, { error: message, runAfter, attempts, partsDone }, message);
      return;
    }
    const rows = await tx.update(jobs).set({ status: 'failed', error: message }).where(mine(job)).returning();
    if (rows.length === 0) return;
    await setActiveBuild(tx, job.repositoryId, {
      state: 'failed',
      error: message,
      minutesLeft: null,
      finishedAt: new Date(),
    });
    await tx
      .update(repositories)
      .set({ status: 'failed', error: message })
      .where(eq(repositories.id, job.repositoryId));
  });
}

/** After a stop, the build may have written its state once more before it noticed. */
export async function settleStopped(db: Db, job: Job): Promise<void> {
  await db.transaction(async (tx) => {
    const repository = await lockRepository(tx, job.repositoryId);
    if (repository?.status === 'stopped') await markStopped(tx, job.repositoryId);
  });
}

/**
 * Before the copy, so that a failed copy shows on the build and can be continued. An update gets a row of its own, unless
 * an earlier one didn't finish: going on with that one keeps all its tries within one limit.
 * Undefined when the job was stopped or deleted.
 */
export async function beginJob(db: Db, job: Job): Promise<Repository | undefined> {
  return db.transaction(async (tx) => {
    const repository = await lockRepository(tx, job.repositoryId);
    const [owned] = await tx.select({ id: jobs.id }).from(jobs).where(mine(job));
    if (repository === undefined || owned === undefined) return undefined;
    const build = await newestBuild(tx, job.repositoryId);
    if (build === undefined) throw new Error('This repository has no build to run.');
    // At its limit too: the server can stop between saving that and closing the job.
    if (job.kind === 'update' && !(build.kind === 'update' && build.state !== 'done'))
      await tx
        .insert(builds)
        .values({ repositoryId: repository.id, kind: 'update', limit: repository.buildLimit });
    else await tx.update(builds).set({ state: 'reading', finishedAt: null }).where(eq(builds.id, build.id));
    await tx
      .update(repositories)
      .set({ status: job.kind === 'build' ? 'building' : 'stale', error: null })
      .where(eq(repositories.id, repository.id));
    return repository;
  });
}

/** Just before the map is changed. False when it already describes this commit, or the job was stopped. */
export async function prepareBuild(db: Db, job: Job, commit: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const repository = await lockRepository(tx, job.repositoryId);
    const [owned] = await tx.select({ id: jobs.id }).from(jobs).where(mine(job));
    if (repository === undefined || owned === undefined) return false;
    const [build, before] = await tx
      .select()
      .from(builds)
      .where(eq(builds.repositoryId, job.repositoryId))
      .orderBy(desc(builds.createdAt))
      .limit(2);
    if (build === undefined) throw new Error('This repository has no build to run.');
    // A build with a commit has changed the map already, which may then be a mix of two commits.
    const mapped = repository.mappedCommit === commit && before?.state === 'done' && before.commit === commit;
    if (build.commit === null && mapped) {
      await tx.delete(builds).where(eq(builds.id, build.id));
      return false;
    }
    await tx.update(builds).set({ commit }).where(eq(builds.id, build.id));
    return true;
  });
}
