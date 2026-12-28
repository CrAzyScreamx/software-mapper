import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Link } from 'shared/api';
import type { Db } from '../db/client.ts';
import { components, connections, files, outsideConnections } from '../db/schema.ts';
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

type Named = { id: string; name: string };

/** What one component uses, and what uses it, strongest first. */
export async function readUses(
  db: Pick<Db, 'select'>,
  repositoryId: string,
  componentId: string,
): Promise<{ uses: Named[]; usedBy: Named[] }> {
  const rows = await db
    .select({ id: components.id, name: components.name })
    .from(components)
    .where(eq(components.repositoryId, repositoryId));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const links = await readLinks(db, repositoryId);
  return {
    uses: links.filter((link) => link.from === componentId).flatMap((link) => byId.get(link.to) ?? []),
    usedBy: links.filter((link) => link.to === componentId).flatMap((link) => byId.get(link.from) ?? []),
  };
}

type Listed = { id: string; path: string; lines: number };

/**
 * Orders files so that the main one of each component comes first: the one other components use most, or else the
 * longest. Tests come last. Use inside the component doesn't count, because small helpers win that.
 */
export async function mainFirst(
  db: Pick<Db, 'select'>,
  repositoryId: string,
): Promise<(a: Listed, b: Listed) => number> {
  const source = alias(files, 'source');
  const target = alias(files, 'target');
  const rows = await db
    .select({ id: target.id, path: source.path, weight: sql<number>`sum(${connections.weight})::int` })
    .from(connections)
    .innerJoin(source, eq(source.id, connections.fromFileId))
    .innerJoin(target, eq(target.id, connections.toFileId))
    .where(
      and(
        eq(connections.repositoryId, repositoryId),
        eq(connections.certainty, 'certain'),
        ne(source.componentId, target.componentId),
      ),
    )
    .groupBy(target.id, source.path);
  const used = new Map<string, number>();
  for (const { id, path, weight } of rows) if (!isTest(path)) used.set(id, (used.get(id) ?? 0) + weight);
  return (a, b) =>
    Number(isTest(a.path)) - Number(isTest(b.path)) ||
    (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) ||
    b.lines - a.lines ||
    a.path.localeCompare(b.path);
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
