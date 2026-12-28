import { randomUUID } from 'node:crypto';
import { afterAll } from 'vitest';
import type { Db } from './client.ts';
import { connectOwnSchema } from './own-schema.ts';

/**
 * A migrated Postgres schema for one test file, dropped when the file is done.
 * Call it once at the top: `const db = await testDb();`
 */
export async function testDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (url === undefined) throw new Error('Set TEST_DATABASE_URL, see docs/build-guide.md');
  const { db, drop } = await connectOwnSchema(url, `test_${randomUUID().replaceAll('-', '')}`);
  afterAll(drop);
  return db;
}
