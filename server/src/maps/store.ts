import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  chunks,
  components,
  connections,
  files,
  outsideConnections,
  symbols,
  systems,
} from '../db/schema.ts';
import { isTest } from '../facts/read.ts';
import type { Facts, FileFacts } from '../facts/read.ts';
import { nearestBy } from './group.ts';
import type { Grouping } from './group.ts';
import type { Tx } from './spend.ts';

type Old = { id: string; path: string; hash: string };

const languageOf = (path: string): string =>
  path.endsWith('.py') ? 'python' : /\.[cm]?tsx?$/.test(path) ? 'typescript' : 'javascript';

/** Postgres takes a limited number of values at once. */
async function inParts<Row>(
  rows: Row[],
  size: number,
  insert: (part: Row[]) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

/** Pairs files that were moved, so they keep their component: the same content, or else the only one with that name. */
function findMoved(gone: Old[], added: FileFacts[]): Map<string, Old> {
  const moved = new Map<string, Old>();
  const left = new Set(gone);
  const pair = (key: (file: { path: string; hash: string }) => string): void => {
    for (const file of added) {
      if (moved.has(file.path)) continue;
      const same = [...left].filter((old) => key(old) === key(file));
      const rivals = added.filter((other) => !moved.has(other.path) && key(other) === key(file));
      if (same[0] && same.length === 1 && rivals.length === 1) {
        moved.set(file.path, same[0]);
        left.delete(same[0]);
      }
    }
  };
  pair((file) => file.hash);
  pair((file) => posix.basename(file.path));
  return moved;
}

/** Replaces the facts of a repository. Files that stay keep their id, component and, if unchanged, their search data. */
export async function saveFacts(tx: Tx, repositoryId: string, facts: Facts): Promise<void> {
  const old = await tx
    .select({ id: files.id, path: files.path, hash: files.hash })
    .from(files)
    .where(eq(files.repositoryId, repositoryId));
  const byPath = new Map(old.map((file) => [file.path, file]));
  const paths = new Set(facts.files.map((file) => file.path));
  const gone = old.filter((file) => !paths.has(file.path));
  const moved = findMoved(
    gone,
    facts.files.filter((file) => !byPath.has(file.path)),
  );
  const kept = new Set([...moved.values()].map((file) => file.id));
  const removed = gone.filter((file) => !kept.has(file.id)).map((file) => file.id);
  await inParts(removed, 1000, (part) => tx.delete(files).where(inArray(files.id, part)));

  const idOf = new Map<string, string>();
  const added: FileFacts[] = [];
  for (const file of facts.files) {
    const before = byPath.get(file.path) ?? moved.get(file.path);
    if (!before) {
      added.push(file);
      continue;
    }
    idOf.set(file.path, before.id);
    if (before.hash === file.hash && before.path === file.path) continue;
    await tx
      .update(files)
      .set({
        path: file.path,
        language: languageOf(file.path),
        lines: file.lines,
        hash: file.hash,
        content: file.code,
        misread: file.misread,
      })
      .where(eq(files.id, before.id));
    await tx.delete(chunks).where(eq(chunks.fileId, before.id));
  }
  await inParts(added, 200, async (part) => {
    const rows = await tx
      .insert(files)
      .values(
        part.map((file) => ({
          repositoryId,
          path: file.path,
          language: languageOf(file.path),
          lines: file.lines,
          hash: file.hash,
          content: file.code,
          misread: file.misread,
        })),
      )
      .returning({ id: files.id, path: files.path });
    for (const row of rows) idOf.set(row.path, row.id);
  });

  // Symbols and connections are cheap to make, and a change in one file can alter those of another.
  await tx.delete(connections).where(eq(connections.repositoryId, repositoryId));
  await tx.delete(symbols).where(eq(symbols.repositoryId, repositoryId));
  await tx.delete(outsideConnections).where(eq(outsideConnections.repositoryId, repositoryId));
  const fileId = (path: string): string => {
    const id = idOf.get(path);
    if (!id) throw new Error(`No file was saved for ${path}`);
    return id;
  };
  const symbolIds = new Map(
    facts.files.map((file) => [file.path, file.symbols.map(() => crypto.randomUUID())]),
  );
  const symbolId = (path: string, at: number | null): string | null =>
    at === null ? null : (symbolIds.get(path)?.[at] ?? null);
  const symbolRows = facts.files.flatMap((file) =>
    file.symbols.map((symbol, at) => ({
      ...symbol,
      id: symbolId(file.path, at) ?? undefined,
      repositoryId,
      fileId: fileId(file.path),
    })),
  );
  await inParts(symbolRows, 2000, (part) => tx.insert(symbols).values(part));
  const connectionRows = facts.connections.map((c) => ({
    repositoryId,
    kind: c.kind,
    certainty: c.certainty,
    weight: c.weight,
    fromFileId: fileId(c.from),
    toFileId: fileId(c.to),
    fromSymbolId: symbolId(c.from, c.fromSymbol),
    toSymbolId: symbolId(c.to, c.toSymbol),
  }));
  await inParts(connectionRows, 2000, (part) => tx.insert(connections).values(part));
  const outsideRows = facts.files.flatMap((file) =>
    file.outside.map((name) => ({ repositoryId, fileId: fileId(file.path), name })),
  );
  await inParts(outsideRows, 2000, (part) => tx.insert(outsideConnections).values(part));
}

export async function saveGrouping(tx: Tx, repositoryId: string, grouping: Grouping): Promise<void> {
  for (const [position, system] of grouping.entries()) {
    const [row] = await tx
      .insert(systems)
      .values({ repositoryId, name: system.name, explanation: system.explanation, position })
      .returning({ id: systems.id });
    if (!row) throw new Error('The system was not saved.');
    for (const [at, component] of system.components.entries()) {
      const [saved] = await tx
        .insert(components)
        .values({
          repositoryId,
          systemId: row.id,
          name: component.name,
          position: at,
          folders: component.units.map((unit) => unit.path),
        })
        .returning({ id: components.id });
      if (!saved) throw new Error('The component was not saved.');
      await inParts(
        component.units.flatMap((unit) => unit.files),
        1000,
        (part) =>
          tx
            .update(files)
            .set({ componentId: saved.id })
            .where(and(eq(files.repositoryId, repositoryId), inArray(files.path, part))),
      );
    }
  }
}

/**
 * Fits the components to the files as they are now: gives new files a place, counts lines, and marks what must be
 * explained again. A component without files goes away, unless it holds the owner's words.
 */
export async function refreshComponents(tx: Tx, repositoryId: string): Promise<void> {
  const inRepository = eq(components.repositoryId, repositoryId);
  // Locks the rows, so an edit made right now is seen.
  const all = await tx
    .select()
    .from(components)
    .where(inRepository)
    .orderBy(components.position)
    .for('update');
  const rows = await tx
    .select({
      id: files.id,
      path: files.path,
      lines: files.lines,
      hash: files.hash,
      componentId: files.componentId,
    })
    .from(files)
    .where(eq(files.repositoryId, repositoryId))
    .orderBy(files.path);
  const placed = rows.filter((file) => file.componentId !== null);
  const folders = all.flatMap((component) =>
    component.folders.map((path) => ({ path, componentId: component.id })),
  );
  for (const file of rows) {
    if (file.componentId !== null) continue;
    const place = nearestBy(file.path, folders, (f) => f.path) ?? nearestBy(file.path, placed, (f) => f.path);
    const componentId = place?.componentId ?? all[0]?.id;
    if (!componentId) continue;
    file.componentId = componentId;
    await tx.update(files).set({ componentId }).where(eq(files.id, file.id));
  }

  for (const component of all) {
    const own = rows.filter((file) => file.componentId === component.id);
    if (own.length === 0 && component.ownerText === null) {
      await tx.delete(components).where(eq(components.id, component.id));
      continue;
    }
    // Changed tests don't change what a component does, so they don't cost a new explanation.
    const code = own.some((file) => !isTest(file.path)) ? own.filter((file) => !isTest(file.path)) : own;
    const codeHash = createHash('sha256')
      .update(code.map((file) => `${file.path}\n${file.hash}`).join('\n'))
      .digest('hex');
    const state = own.length === 0 || codeHash === component.explainedHash ? 'done' : 'waiting';
    await tx
      .update(components)
      .set({ lines: own.reduce((sum, file) => sum + file.lines, 0), codeHash, state })
      .where(eq(components.id, component.id));
  }
  await tx
    .delete(systems)
    .where(
      and(
        eq(systems.repositoryId, repositoryId),
        sql`not exists (select 1 from ${components} where ${components.systemId} = ${systems.id})`,
      ),
    );
}

export async function hasGrouping(tx: Pick<Tx, 'select'>, repositoryId: string): Promise<boolean> {
  return (
    (
      await tx
        .select({ id: components.id })
        .from(components)
        .where(eq(components.repositoryId, repositoryId))
        .limit(1)
    ).length > 0
  );
}
