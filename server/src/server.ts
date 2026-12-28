import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { printSetupCode } from './auth/setup.ts';
import type { Db } from './db/client.ts';
import { startChecks } from './github/check.ts';
import { removeOldCopies } from './github/copy.ts';
import { startWorker, type Runs } from './worker.ts';

/** Starts everything on a migrated database. Without `hostname` it can be reached from other computers. `stop` gives an unfinished job back first. */
export async function startServer(
  db: Db,
  runs: Runs,
  port: number,
  hostname?: string,
): Promise<{ stop: () => Promise<void> }> {
  await removeOldCopies();
  await printSetupCode(db);
  const server = await new Promise<ReturnType<typeof serve>>((ready, reject) => {
    const starting = serve(
      { fetch: createApp(db).fetch, port, ...(hostname === undefined ? {} : { hostname }) },
      () => {
        ready(starting);
      },
    );
    starting.once('error', reject);
  });
  const worker = await startWorker(db, runs);
  const stopChecks = startChecks(db);
  return {
    stop: async () => {
      stopChecks();
      server.close();
      await worker.stop();
    },
  };
}

/** Runs `stop` once, on Ctrl+C or when the system ends the program. */
export function stopOnSignal(stop: () => Promise<void>): void {
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await stop();
    process.exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void shutdown());
}
