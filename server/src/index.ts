import { connect, runMigrations } from './db/client.ts';
import { env } from './env.ts';
import { runBuild, runUpdate } from './maps/build.ts';
import { startServer, stopOnSignal } from './server.ts';

const { db, pool } = connect(env.DATABASE_URL);
await runMigrations(db);
const server = await startServer(db, { build: runBuild, update: runUpdate }, env.PORT);
console.log(`Software Mapper runs on port ${env.PORT}.`);
stopOnSignal(async () => {
  await server.stop();
  await pool.end();
});
