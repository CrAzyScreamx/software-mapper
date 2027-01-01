import { DrizzleQueryError } from 'drizzle-orm';
import { connect, runMigrations } from './db/client.ts';
import { env } from './env.ts';
import { runBuild, runUpdate } from './maps/build.ts';
import { startServer, stopOnSignal } from './server.ts';

/** One sentence for what the owner can fix, such as a wrong password or a taken port. Anything else is shown whole. */
function giveUp(what: string, error: unknown): never {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  // A name with two addresses fails with a list of errors, which has a code but no message.
  const { code, message } = (cause ?? {}) as { code?: string; message?: string };
  console.error(`Software Mapper could not start. ${what}:`, code === undefined ? error : message || code);
  process.exit(1);
}

const { db, pool } = connect(env.DATABASE_URL);
await runMigrations(db).catch((error: unknown) =>
  giveUp('The database in DATABASE_URL does not work', error),
);
const server = await startServer(db, { build: runBuild, update: runUpdate }, env.PORT).catch(
  (error: unknown) => giveUp(`Opening port ${env.PORT} or preparing the server failed`, error),
);
console.log(`Software Mapper runs on port ${env.PORT}.`);
stopOnSignal(async () => {
  await server.stop();
  await pool.end();
});
