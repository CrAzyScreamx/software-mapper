import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { printSetupCode } from './auth/setup.ts';
import { connect, runMigrations } from './db/client.ts';
import { env } from './env.ts';
import { startChecks } from './github/check.ts';
import { removeOldCopies } from './github/copy.ts';
import { runBuild, runUpdate } from './maps/build.ts';
import { startWorker } from './worker.ts';

const { db, pool } = connect(env.DATABASE_URL);
await runMigrations(db);
await removeOldCopies();
await printSetupCode(db);

const worker = await startWorker(db, { build: runBuild, update: runUpdate });
const stopChecks = startChecks(db);
const server = serve({ fetch: createApp(db).fetch, port: env.PORT }, () => {
  console.log(`Software Mapper runs on port ${env.PORT}.`);
});

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  stopChecks();
  server.close();
  await worker.stop();
  await pool.end();
  process.exit(0);
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void shutdown());
