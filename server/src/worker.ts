import { setTimeout as sleep } from 'node:timers/promises';
import { DrizzleQueryError, eq } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import type { Db } from './db/client.ts';
import { repositories } from './db/schema.ts';
import { copyRepository } from './github/copy.ts';
import {
  beginJob,
  claim,
  fail,
  finish,
  NoRetry,
  prepareBuild,
  release,
  releaseAll,
  renew,
  settleStopped,
  type Job,
} from './jobs/queue.ts';

type Run = (input: {
  db: Db;
  repositoryId: string;
  dir: string;
  commit: string;
  signal: AbortSignal;
}) => Promise<unknown>;
export type Runs = Record<Job['kind'], Run>;

const POLL_MS = 2000;
/** Without the database for this long, another worker may soon take the job. */
const GIVE_UP_MS = 90_000;

/** Works through the jobs until `stop` is called, which gives an unfinished job back. */
export async function startWorker(
  db: Db,
  runs: Runs,
  pollMs = POLL_MS,
): Promise<{ stop: () => Promise<void> }> {
  await releaseAll(db);
  const shutdown = new AbortController();
  const loop = async () => {
    while (!shutdown.signal.aborted) {
      try {
        const job = await claim(db);
        if (job !== undefined) {
          await runJob(db, runs, job, shutdown.signal, pollMs);
          continue;
        }
      } catch (error) {
        console.error('The worker had a problem and goes on:', error);
      }
      await sleep(pollMs, undefined, { signal: shutdown.signal }).catch(() => undefined);
    }
  };
  const ended = loop();
  return {
    stop: async () => {
      shutdown.abort();
      await ended;
    },
  };
}

async function runJob(db: Db, runs: Runs, job: Job, shutdown: AbortSignal, pollMs: number): Promise<void> {
  // The first claim counts as attempt 1, so after a fourth the worker died on at least the last try.
  if (job.attempts > 3) {
    await fail(db, job, job.error ?? 'The server stopped three times while working on this.');
    return;
  }
  const lost = new AbortController();
  let renewedAt = Date.now();
  const heartbeat = setInterval(() => {
    renew(db, job)
      .then((kept) => {
        if (kept) renewedAt = Date.now();
        else lost.abort();
      })
      .catch(() => {
        if (Date.now() - renewedAt > GIVE_UP_MS) lost.abort();
      });
  }, pollMs);

  try {
    const repository = await beginJob(db, job);
    if (repository === undefined) return;
    const signal = AbortSignal.any([shutdown, lost.signal]);
    await copyRepository(db, repository, signal, async ({ dir, commit, repository: current }) => {
      await db
        .update(repositories)
        .set({ name: current.name, defaultBranch: current.defaultBranch })
        .where(eq(repositories.id, repository.id));
      const needed = await prepareBuild(db, job, commit);
      if (needed) await runs[job.kind]({ db, repositoryId: repository.id, dir, commit, signal });
      signal.throwIfAborted();
      await finish(db, job, commit, !needed);
    });
  } catch (error) {
    if (lost.signal.aborted) return;
    if (shutdown.aborted) {
      await release(db, job);
      return;
    }
    console.error(`Job ${job.id} (${job.kind}) failed, attempt ${job.attempts}:`, error);
    // 409 is how the copy says that the repository itself is the reason, for example its size.
    const final = error instanceof NoRetry || (error instanceof HTTPException && error.status === 409);
    await fail(db, job, describe(error), final);
  } finally {
    clearInterval(heartbeat);
    await settleStopped(db, job);
  }
}

/** Shown to the owner. Database errors hold queries and code, so those stay in the log. */
function describe(error: unknown): string {
  const internal =
    !(error instanceof Error) || error instanceof DrizzleQueryError || error instanceof TypeError;
  return internal
    ? 'Something went wrong on the server. Its log has the details.'
    : error.message.slice(0, 500);
}
