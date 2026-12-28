import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { connect, MIGRATIONS, type Db } from './client.ts';

/**
 * For tests and the demo: all tables in a Postgres schema of their own, so nothing else in the database is touched.
 * A schema with this name is emptied first.
 */
export async function connectOwnSchema(
  url: string,
  schema: `test_${string}` | 'demo',
): Promise<{ db: Db; drop: () => Promise<void> }> {
  const { db, pool } = connect(url, `-c search_path=${schema},public`);
  const journal = JSON.parse(await readFile(join(MIGRATIONS, 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  const client = await pool.connect();
  try {
    await client.query('begin');
    // Creating the extension in parallel fails, even with "if not exists".
    await client.query('select pg_advisory_xact_lock(5455)');
    await client.query(`drop schema if exists ${schema} cascade`);
    await client.query(`create schema ${schema}`);
    for (const { tag } of journal.entries) {
      const migration = await readFile(join(MIGRATIONS, `${tag}.sql`), 'utf8');
      // drizzle-kit writes foreign keys to "public", whatever the search path.
      await client.query(migration.replaceAll('"public".', ''));
    }
    await client.query('commit');
  } finally {
    client.release();
  }
  return {
    db,
    drop: async () => {
      await pool.query(`drop schema if exists ${schema} cascade`);
      await pool.end();
    },
  };
}
