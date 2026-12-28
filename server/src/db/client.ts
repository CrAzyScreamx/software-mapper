import { fileURLToPath } from 'node:url';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as schema from './schema.ts';

export type Db = NodePgDatabase<typeof schema>;

export const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));

export function connect(url: string, options?: string): { db: Db; pool: Pool } {
  const pool = new Pool({ connectionString: url, ...(options === undefined ? {} : { options }) });
  // Without a listener, a dropped idle connection would end the process.
  pool.on('error', (error) => {
    console.error('Database connection lost:', error.message);
  });
  return { db: drizzle({ client: pool, schema, casing: 'snake_case' }), pool };
}

/** The first migration creates the vector extension, so the database user needs that right the first time. */
export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS });
}
