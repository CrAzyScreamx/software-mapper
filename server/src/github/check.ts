import type { Db } from '../db/client.ts';
import { repositories } from '../db/schema.ts';
import { noteCommit } from '../jobs/queue.ts';
import { installationToken, readNewestCommit } from './app.ts';

const EVERY_MS = 15 * 60_000;

/** For servers GitHub can't reach, and for pushes that got lost. */
export async function checkForCommits(db: Db): Promise<void> {
  for (const { id, name, installationId, githubId } of await db.select().from(repositories)) {
    try {
      const token = await installationToken(db, installationId, githubId);
      await noteCommit(db, id, await readNewestCommit(token, name));
    } catch (error) {
      console.error(
        `Could not look for new commits in ${name}:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}

/** Checks now and every 15 minutes. Returns a function that ends it. */
export function startChecks(db: Db): () => void {
  const check = () => {
    checkForCommits(db).catch((error: unknown) => {
      console.error('Could not look for new commits:', error instanceof Error ? error.message : error);
    });
  };
  check();
  const timer = setInterval(check, EVERY_MS);
  return () => {
    clearInterval(timer);
  };
}
