import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { printSetupCode } from './auth/setup.ts';
import type { Db } from './db/client.ts';
import { getApp } from './github/app.ts';
import { startChecks } from './github/check.ts';
import { removeOldCopies } from './github/copy.ts';
import { embedGaps } from './lookups/index.ts';
import { settleLost } from './maps/spend.ts';
import { startWorker, type Runs } from './worker.ts';

/** Starts everything on a migrated database. Without `hostname` it can be reached from other computers. `stop` gives an unfinished job back first. */
export async function startServer(
  db: Db,
  runs: Runs,
  port: number,
  hostname?: string,
): Promise<{ stop: () => Promise<void> }> {
  let prepared: () => void = () => undefined;
  const ready = new Promise<void>((done) => (prepared = done));
  const app = createApp(db);
  // The port comes first: if another server has it, that one still needs its copies and its setup code.
  const server = await new Promise<ReturnType<typeof serve>>((listening, reject) => {
    const starting = serve(
      {
        fetch: async (request, bindings) => {
          await ready;
          return app.fetch(request, bindings);
        },
        port,
        ...(hostname === undefined ? {} : { hostname }),
      },
      () => {
        listening(starting);
      },
    );
    starting.once('error', reject);
  });
  // With another ENCRYPTION_KEY nobody could sign in, and this error says why.
  await getApp(db);
  await removeOldCopies();
  await printSetupCode(db);
  await settleLost(db);
  prepared();
  const worker = await startWorker(db, runs);
  const stopChecks = startChecks(db);
  const stopping = new AbortController();
  const indexing = embedGaps(db, stopping.signal).catch((error: unknown) => {
    if (!stopping.signal.aborted) console.error('Reading the meaning of the code stopped:', error);
  });
  return {
    stop: async () => {
      stopChecks();
      stopping.abort();
      await indexing;
      await worker.stop();
      // Last, because the port keeps a second server from starting while calls to Claude are still under way.
      server.close();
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
