import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import { connect, MIGRATIONS, type Db } from './client.ts';

/**
 * A migrated Postgres schema for one test file, dropped when the file is done.
 * Call it once at the top: `const db = await testDb();`
 */
export async function testDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (url === undefined) throw new Error('Set TEST_DATABASE_URL, see docs/build-guide.md');
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  const { db, pool } = connect(url, `-c search_path=${schema},public`);
  afterAll(async () => {
    await pool.query(`drop schema if exists ${schema} cascade`);
    await pool.end();
  });

  const journal = JSON.parse(await readFile(join(MIGRATIONS, 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  const client = await pool.connect();
  try {
    await client.query('begin');
    // Creating the extension in parallel fails, even with "if not exists".
    await client.query('select pg_advisory_xact_lock(5455)');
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
  return db;
}
