import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Link } from 'shared/api';
import type { Db } from '../db/client.ts';
import { connections, files, outsideConnections } from '../db/schema.ts';
import { isTest } from '../facts/read.ts';

/** What components use of each other, strongest first. Guesses and tests are left out. */
export async function readLinks(db: Pick<Db, 'select'>, repositoryId: string): Promise<Link[]> {
  const source = alias(files, 'source');
  const target = alias(files, 'target');
  const rows = await db
    .select({
      path: source.path,
      from: source.componentId,
      to: target.componentId,
      weight: sql<number>`sum(${connections.weight})::int`,
    })
    .from(connections)
    .innerJoin(source, eq(source.id, connections.fromFileId))
    .innerJoin(target, eq(target.id, connections.toFileId))
    .where(
      and(
        eq(connections.repositoryId, repositoryId),
        eq(connections.certainty, 'certain'),
        isNotNull(source.componentId),
        isNotNull(target.componentId),
        ne(source.componentId, target.componentId),
      ),
    )
    .groupBy(source.path, source.componentId, target.componentId);
  const links = new Map<string, Link>();
  for (const { path, from, to, weight } of rows) {
    if (!from || !to || isTest(path)) continue;
    const link = links.get(from + to) ?? { from, to, weight: 0 };
    link.weight += weight;
    links.set(from + to, link);
  }
  return [...links.values()].sort((a, b) => b.weight - a.weight);
}

/** Packages and services a component uses, the most used first. */
export async function readOutside(db: Pick<Db, 'select'>, componentId: string): Promise<string[]> {
  const rows = await db
    .select({ name: outsideConnections.name, path: files.path })
    .from(outsideConnections)
    .innerJoin(files, eq(files.id, outsideConnections.fileId))
    .where(eq(files.componentId, componentId));
  const counts = new Map<string, number>();
  for (const { name, path } of rows) if (!isTest(path)) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}
