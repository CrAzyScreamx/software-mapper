import type { Estimate, EstimateAnswer } from 'shared/api';
import type { Db } from '../db/client.ts';
import { codeToken, readNewestCommit, type GitHubRepository } from '../github/app.ts';
import { copyRepository } from '../github/copy.ts';
import { estimateBuild } from '../maps/estimate.ts';
import { findAvailable } from './service.ts';

const KEEP_MS = 60 * 60_000;
/**
 * For so long a result is given without looking for a newer commit, or a busy repository would never get an answer.
 * A failure is told only for so long: the owner's next visit starts a new count.
 */
const FRESH_MS = 60_000;

type Count =
  | { state: 'counting' }
  | { state: 'ready'; estimate: Estimate; commit: string; at: number }
  | { state: 'failed'; error: unknown; at: number };

// ponytail: in memory, so a restart counts again. One entry per repository.
const counts = new Map<number, Count>();
/** One at a time: each can fill the disk with 2 GB, and reading takes much memory. */
let last: Promise<void> = Promise.resolve();

/** Answers at once. The page asks again while it is counting, and a failure is told once. */
export async function readEstimate(db: Db, githubId: number): Promise<EstimateAnswer> {
  const known = counts.get(githubId);
  if (known?.state === 'counting') return known;
  const age = known === undefined ? Infinity : Date.now() - known.at;
  if (known?.state === 'failed' && age < FRESH_MS) {
    counts.delete(githubId);
    throw known.error;
  }
  if (known?.state === 'ready' && age < FRESH_MS) return { state: 'ready', estimate: known.estimate };

  const found = await findAvailable(db, githubId);
  if (known?.state === 'ready' && age < KEEP_MS) {
    const commit = await readNewestCommit(await codeToken(db, found), found.name);
    if (commit === known.commit) return { state: 'ready', estimate: known.estimate };
  }
  // Another request may have started it in the meantime.
  if (counts.get(githubId) === known) {
    counts.set(githubId, { state: 'counting' });
    last = last.then(() => count(db, found));
  }
  return { state: 'counting' };
}

async function count(db: Db, found: GitHubRepository): Promise<void> {
  const { githubId } = found;
  try {
    await copyRepository(db, found, new AbortController().signal, async ({ dir, commit, repository }) => {
      const estimate = { githubId, name: repository.name, ...(await estimateBuild(dir)) };
      counts.set(githubId, { state: 'ready', estimate, commit, at: Date.now() });
    });
  } catch (error) {
    counts.set(githubId, { state: 'failed', error, at: Date.now() });
  }
}
