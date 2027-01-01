import { cosineDistance, eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { chunks, repositories } from './schema.ts';
import { testDb } from './testing.ts';

const db = await testDb();

test('chunks are found by name, by text and by meaning, and go when their repository is deleted', async () => {
  const [repository] = await db
    .insert(repositories)
    .values({
      githubId: 1,
      installationId: 1,
      name: 'a/b',
      slug: 'b',
      defaultBranch: 'main',
      status: 'ready',
    })
    .returning();
  const repositoryId = repository?.id ?? '';
  const near = Array.from({ length: 384 }, () => 0.5);
  await db.insert(chunks).values([
    { repositoryId, names: 'getUser get user', text: 'loads people', embedding: near },
    { repositoryId, names: 'other', text: 'nothing', embedding: near.map((n, i) => (i % 2 ? n : -n)) },
  ]);

  const byWord = (query: string) =>
    db
      .select({ names: chunks.names })
      .from(chunks)
      .where(sql`${chunks.search} @@ websearch_to_tsquery('english', ${query})`);
  expect(await byWord('getUser')).toHaveLength(1);
  expect(await byWord('loading')).toHaveLength(1);

  const [closest] = await db.select().from(chunks).orderBy(cosineDistance(chunks.embedding, near)).limit(1);
  expect(closest?.names).toBe('getUser get user');

  await db.delete(repositories).where(eq(repositories.id, repositoryId));
  expect(await db.$count(chunks)).toBe(0);
});
