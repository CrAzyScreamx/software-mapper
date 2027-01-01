import { and, asc, desc, eq, isNotNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Link } from 'shared/api';
import type { Db } from '../db/client.ts';
import { components, connections, files, outsideConnections, symbols } from '../db/schema.ts';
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

const LINES_PER_NAME = 3;
const CALLER_LINE = 160;

/**
 * Lines elsewhere that call a component, such as `create in reports.py send: await client.create(body)`. They say what
 * it is for, which its own code often doesn't. The first line of every name comes before the second of any.
 */
export async function readCallers(db: Pick<Db, 'select'>, componentId: string): Promise<string[]> {
  const source = alias(files, 'source');
  const target = alias(files, 'target');
  const caller = alias(symbols, 'caller');
  const rows = await db
    .select({
      name: symbols.name,
      path: source.path,
      to: target.path,
      content: source.content,
      caller: caller.name,
      startLine: caller.startLine,
      endLine: caller.endLine,
    })
    .from(connections)
    .innerJoin(source, eq(source.id, connections.fromFileId))
    .innerJoin(target, eq(target.id, connections.toFileId))
    .innerJoin(symbols, eq(symbols.id, connections.toSymbolId))
    .leftJoin(caller, eq(caller.id, connections.fromSymbolId))
    .where(
      and(
        eq(target.componentId, componentId),
        sql`${source.componentId} is distinct from ${target.componentId}`,
        eq(connections.kind, 'call'),
        eq(connections.certainty, 'certain'),
      ),
    )
    .orderBy(desc(connections.weight), asc(source.path), asc(caller.startLine), asc(symbols.name));
  const found = new Map<string, string[]>();
  for (const { name, path, to, content, caller: by, startLine, endLine } of rows) {
    const own = found.get(name) ?? [];
    if (isTest(path) || own.length >= LINES_PER_NAME) continue;
    const short = RegExp.escape(name.split('.').at(-1) ?? name);
    const module = RegExp.escape(
      to
        .split('/')
        .at(-1)
        ?.replace(/\.\w+$/, '') ?? '',
    );
    const lines = content
      .split('\n')
      .slice((startLine ?? 1) - 1, endLine ?? undefined)
      .filter((text) => !/^\s*(\/\/|#|\*|(async )?def |(export )?(async )?function )/.test(text));
    // `client.get(` before `get(` or `<Get`, and `db.get(` last: other things have a `get` too.
    const line = [
      `(?<![\\p{L}\\p{N}_$])${module}\\.${short}\\(`,
      `(?<![\\p{L}\\p{N}_$.])${short}\\(|<${short}(?![\\p{L}\\p{N}_$])`,
      `\\.${short}\\(`,
    ]
      .map((call) => lines.find((text) => new RegExp(call, 'u').test(text)))
      .find((text) => text !== undefined);
    if (line === undefined) continue;
    const text = `${name} in ${path.split('/').slice(-2).join('/')}${by ? ` ${by}` : ''}: ${line.trim()}`;
    found.set(name, [...own, text.slice(0, CALLER_LINE).toWellFormed()]);
  }
  return Array.from({ length: LINES_PER_NAME }, (_, i) =>
    [...found.values()].flatMap((own) => own[i] ?? []),
  ).flat();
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
