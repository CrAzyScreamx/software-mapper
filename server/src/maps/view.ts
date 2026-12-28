import type {
  Build,
  CodeMap,
  ComponentDetail,
  Explanation,
  FileDetail,
  FilePage,
  KeepExplanation,
  SaveExplanation,
  Snippet,
} from 'shared/api';
import { and, asc, count, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { components, connections, files, repositories, symbols, systems } from '../db/schema.ts';
import { continueAdds, isWaiting, newestBuild, waitingFor } from '../jobs/queue.ts';
import { toRepository } from '../repositories/service.ts';
import { NO_EXPLANATION } from './explain.ts';
import { mainFirst, readLinks, readOutside } from './links.ts';
import { NO_CODE } from './store.ts';

const SNIPPET_LINES = 40;
const FIRST_FILES = 20;
const PAGE_FILES = 100;

type Tx = Pick<Db, 'select'>;
/** One moment in time, so nothing in the answer points at something that isn't in it. */
const AT_ONE_MOMENT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

const readMap = async (tx: Tx, repositoryId: string): Promise<Build['map']> => ({
  systems: await tx
    .select({ id: systems.id, name: systems.name, explanation: systems.explanation })
    .from(systems)
    .where(eq(systems.repositoryId, repositoryId))
    .orderBy(asc(systems.position)),
  components: await tx
    .select({
      id: components.id,
      systemId: components.systemId,
      name: components.name,
      lines: components.lines,
      state: components.state,
    })
    .from(components)
    .where(eq(components.repositoryId, repositoryId))
    .orderBy(asc(components.position)),
  links: await readLinks(tx, repositoryId),
});

const readRepository = async (db: Tx, id: string): Promise<typeof repositories.$inferSelect> => {
  const [repository] = await db.select().from(repositories).where(eq(repositories.id, id));
  if (!repository) throw new HTTPException(404, { message: 'This repository has no map.' });
  return repository;
};

export async function readCodeMap(db: Db, repositoryId: string): Promise<CodeMap> {
  return db.transaction(async (tx) => {
    const own = await tx
      .select({
        id: files.id,
        componentId: sql<string>`${files.componentId}`,
        path: files.path,
        lines: files.lines,
      })
      .from(files)
      .where(and(eq(files.repositoryId, repositoryId), isNotNull(files.componentId)));
    return {
      repository: toRepository(await readRepository(tx, repositoryId)),
      ...(await readMap(tx, repositoryId)),
      files: own.sort(await mainFirst(tx, repositoryId)),
    };
  }, AT_ONE_MOMENT);
}

export async function readBuild(db: Db, repositoryId: string): Promise<Build> {
  const build = await newestBuild(db, repositoryId);
  if (!build) throw new HTTPException(404, { message: 'This repository has no build.' });
  const [misread] = await db
    .select({ files: count() })
    .from(files)
    .where(and(eq(files.repositoryId, repositoryId), eq(files.misread, true)));
  const { state, percent, spent, limit, minutesLeft, weeklyUse, error } = build;
  const waiting = await isWaiting(db, repositoryId);
  const repository = await readRepository(db, repositoryId);
  return {
    state: waiting ? 'queued' : state,
    // A finished build says nothing about the update that waits.
    percent: waiting && state === 'done' ? 0 : percent,
    spent,
    limit,
    minutesLeft,
    weeklyUse,
    misreadFiles: misread?.files ?? 0,
    leftOutFiles: repository.leftOutFiles,
    waitingFor: await waitingFor(db, repositoryId),
    continueAdds: waiting ? 0 : continueAdds(build, repository),
    error,
    map: await db.transaction((tx) => readMap(tx, repositoryId), AT_ONE_MOMENT),
  };
}

type ComponentRow = typeof components.$inferSelect;

const toExplanation = (row: ComponentRow): Explanation => {
  const codeChanged =
    row.ownerText !== null && (row.ownerSawHash !== row.codeHash || row.codeHash === NO_CODE);
  const upToDate = row.explainedHash === row.codeHash && row.explanation !== NO_EXPLANATION;
  return {
    text: row.ownerText ?? row.explanation,
    writtenBy: row.ownerText === null ? 'claude' : 'owner',
    codeChanged,
    suggestion: codeChanged && upToDate && row.explanation ? row.explanation : null,
    version: row.codeHash ?? '',
  };
};

const missing = (): HTTPException => new HTTPException(404, { message: 'This component is not on the map.' });

const oneComponent = (repositoryId: string, componentId: string) =>
  and(eq(components.id, componentId), eq(components.repositoryId, repositoryId));

export async function readComponent(
  db: Db,
  repositoryId: string,
  componentId: string,
): Promise<ComponentDetail> {
  const [found] = await db
    .select({ component: components, system: { id: systems.id, name: systems.name } })
    .from(components)
    .innerJoin(systems, eq(systems.id, components.systemId))
    .where(oneComponent(repositoryId, componentId));
  if (!found) throw missing();
  const { component, system } = found;
  const names = new Map(
    (
      await db
        .select({ id: components.id, name: components.name })
        .from(components)
        .where(eq(components.repositoryId, repositoryId))
    ).map((row) => [row.id, row.name]),
  );
  const links = await readLinks(db, repositoryId);
  const named = (ids: string[]): { id: string; name: string }[] =>
    ids.flatMap((id) => ({ id, name: names.get(id) ?? '' }));
  const own = await listFiles(db, repositoryId, componentId);
  return {
    id: component.id,
    name: component.name,
    system,
    lines: component.lines,
    explanation: toExplanation(component),
    uses: named(links.filter((link) => link.from === componentId).map((link) => link.to)),
    usedBy: named(links.filter((link) => link.to === componentId).map((link) => link.from)),
    outside: await readOutside(db, componentId),
    fileCount: own.length,
    files: await readDetails(db, own.slice(0, FIRST_FILES)),
  };
}

type Listed = { id: string; path: string; lines: number };

/** Every file of a component without its code, main file first. */
const listFiles = async (db: Db, repositoryId: string, componentId: string): Promise<Listed[]> =>
  (
    await db
      .select({ id: files.id, path: files.path, lines: files.lines })
      .from(files)
      .where(eq(files.componentId, componentId))
  ).sort(await mainFirst(db, repositoryId));

/** The code is loaded for these files only, because a component can hold thousands. */
async function readDetails(db: Db, listed: Listed[]): Promise<FileDetail[]> {
  const ids = listed.map((file) => file.id);
  const rows = await db
    .select({ id: files.id, explanation: files.explanation, content: files.content })
    .from(files)
    .where(inArray(files.id, ids));
  const found = new Map(rows.map((row) => [row.id, row]));
  const starts = await mainSymbols(db, ids);
  return listed.flatMap(({ id, path, lines }) => {
    const row = found.get(id);
    if (!row) return [];
    const snippet = snippetOf(id, path, row.content, starts.get(id));
    return { id, path, lines, explanation: row.explanation, snippet };
  });
}

/** One page of a component's files in the same order. `q` is a part of the path; the file with exactly that path comes first. */
export async function readFiles(
  db: Db,
  repositoryId: string,
  componentId: string,
  { q, after }: { q: string; after: number },
): Promise<FilePage> {
  const [component] = await db
    .select({ id: components.id })
    .from(components)
    .where(oneComponent(repositoryId, componentId));
  if (!component) throw missing();
  const wanted = q.toLowerCase();
  const fitting = (await listFiles(db, repositoryId, componentId))
    .filter((file) => file.path.toLowerCase().includes(wanted))
    .sort((a, b) => Number(b.path === q) - Number(a.path === q));
  const end = after + PAGE_FILES;
  return {
    files: await readDetails(db, fitting.slice(after, end)),
    next: end < fitting.length ? String(end) : null,
  };
}

type Range = { startLine: number; endLine: number };

/** For each file, the function or class that is used most from elsewhere, or else the longest. */
async function mainSymbols(db: Db, fileIds: string[]): Promise<Map<string, Range>> {
  if (fileIds.length === 0) return new Map();
  const uses = sql<number>`coalesce(sum(${connections.weight}), 0)::int`;
  const rows = await db
    .select({ fileId: symbols.fileId, startLine: symbols.startLine, endLine: symbols.endLine })
    .from(symbols)
    .leftJoin(connections, eq(connections.toSymbolId, symbols.id))
    .where(inArray(symbols.fileId, fileIds))
    .groupBy(symbols.id)
    .orderBy(asc(uses), asc(sql`${symbols.endLine} - ${symbols.startLine}`));
  return new Map(rows.map(({ fileId, ...range }) => [fileId, range]));
}

function snippetOf(
  fileId: string,
  path: string,
  content: string,
  range: Range = { startLine: 1, endLine: Infinity },
): Snippet {
  const lines = content.replace(/\n$/, '').split('\n');
  const code = lines
    .slice(range.startLine - 1, Math.min(range.endLine, range.startLine - 1 + SNIPPET_LINES))
    .join('\n');
  return { fileId, path, startLine: range.startLine, code };
}

async function change(
  db: Db,
  repositoryId: string,
  componentId: string,
  values: Parameters<ReturnType<Db['update']>['set']>[0],
): Promise<Explanation> {
  const [row] = await db
    .update(components)
    .set(values)
    .where(oneComponent(repositoryId, componentId))
    .returning();
  if (!row) throw missing();
  return toExplanation(row);
}

export const saveOwnText = (
  db: Db,
  repositoryId: string,
  componentId: string,
  { text, version }: SaveExplanation,
): Promise<Explanation> =>
  change(db, repositoryId, componentId, {
    // Postgres can't store a zero character.
    ownerText: text.replaceAll('\0', ''),
    ownerSawHash: version,
    ownerEditedAt: new Date(),
  });

export const keepOwnText = (
  db: Db,
  repositoryId: string,
  componentId: string,
  { version }: KeepExplanation,
): Promise<Explanation> => change(db, repositoryId, componentId, { ownerSawHash: version });

export const useClaudeText = (db: Db, repositoryId: string, componentId: string): Promise<Explanation> =>
  change(db, repositoryId, componentId, { ownerText: null, ownerSawHash: null, ownerEditedAt: null });
