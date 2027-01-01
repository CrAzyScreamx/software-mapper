import { and, asc, eq, inArray, isNull, ne, notExists, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { chunks, components, files, repositories, symbols } from '../db/schema.ts';
import { cutFile, words } from './chunks.ts';
import { embed } from './embed.ts';

/** The model reads about this many characters; more only makes it slower. */
const EMBEDDED_CHARACTERS = 1800;
/** Shown for a function that was found by what is said about it. */
const MOST_LINES = 80;
const FILES_AT_ONCE = 50;
const ROWS_AT_ONCE = 64;

/**
 * Makes files searchable by names and text, which is fast. Changed files lose their search data when they are saved.
 * Finding them by meaning needs `embedMissing`, which can take an hour.
 */
export async function saveChunks(db: Db, repositoryId: string, signal: AbortSignal): Promise<void> {
  const waiting = await db
    .select({ id: files.id })
    .from(files)
    .where(
      and(
        eq(files.repositoryId, repositoryId),
        ne(files.content, ''),
        notExists(
          db
            .select({ id: chunks.id })
            .from(chunks)
            .where(and(eq(chunks.fileId, files.id), isNull(chunks.componentId))),
        ),
      ),
    )
    .orderBy(files.path);
  for (let i = 0; i < waiting.length; i += FILES_AT_ONCE) {
    signal.throwIfAborted();
    const ids = waiting.slice(i, i + FILES_AT_ONCE).map((file) => file.id);
    const rows = await db
      .select({ id: files.id, path: files.path, content: files.content })
      .from(files)
      .where(inArray(files.id, ids));
    const known = Map.groupBy(
      await db.select().from(symbols).where(inArray(symbols.fileId, ids)),
      (symbol) => symbol.fileId,
    );
    // In one transaction, so a file never has only some of its pieces.
    await db.transaction(async (tx) => {
      const pieces = rows.flatMap((file) =>
        cutFile(file.path, file.content, known.get(file.id) ?? []).map((piece) => ({
          ...piece,
          repositoryId,
          fileId: file.id,
        })),
      );
      for (let at = 0; at < pieces.length; at += 1000)
        await tx.insert(chunks).values(pieces.slice(at, at + 1000));
    });
  }
}

/** Reads the meaning of everything that has none yet, for a whole repository or one component's texts. */
export async function embedMissing(
  db: Db,
  { repositoryId, componentId }: { repositoryId: string; componentId?: string },
  signal?: AbortSignal,
  onProgress: (done: number, all: number) => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  const waiting = await db
    .select({ id: chunks.id })
    .from(chunks)
    .leftJoin(files, eq(files.id, chunks.fileId))
    .where(
      and(
        eq(chunks.repositoryId, repositoryId),
        isNull(chunks.embedding),
        componentId === undefined ? undefined : eq(chunks.componentId, componentId),
      ),
    )
    // What is said about components first: it is little, and answers the most questions.
    .orderBy(sql`${chunks.componentId} is null`, asc(files.path), asc(chunks.startLine));
  for (let i = 0; i < waiting.length; i += ROWS_AT_ONCE) {
    signal?.throwIfAborted();
    const ids = waiting.slice(i, i + ROWS_AT_ONCE).map((row) => row.id);
    const rows = await db
      .select({
        id: chunks.id,
        names: chunks.names,
        path: files.path,
        // A sentence about one function says more by itself.
        about: sql<string>`case when ${chunks.componentId} is null or ${chunks.startLine} is null then ${files.explanation} end`,
        text: sql<string>`left(${chunks.text}, ${EMBEDDED_CHARACTERS})`,
      })
      .from(chunks)
      .leftJoin(files, eq(files.id, chunks.fileId))
      .where(inArray(chunks.id, ids));
    const vectors = await embed(
      rows.map((row) =>
        `${row.path === null ? row.names : words(row.path)}\n${row.about ? `${row.about}\n` : ''}${row.text}`.slice(
          0,
          EMBEDDED_CHARACTERS,
        ),
      ),
      signal,
    );
    const values = rows.map((row, at) => sql`(${row.id}::uuid, ${JSON.stringify(vectors[at])}::vector)`);
    if (values.length > 0)
      await db.execute(
        sql`update ${chunks} set embedding = found.embedding from (values ${sql.join(values, sql`, `)}) as found (id, embedding) where ${chunks.id} = found.id`,
      );
    await onProgress(Math.min(waiting.length, i + ROWS_AT_ONCE), waiting.length);
  }
}

/**
 * Saves a component's explanation for search, the owner's words if there are any, and what is said about its files.
 * They are found by names and text until `embedMissing` runs.
 */
export async function saveTexts(db: Db, componentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // The lock keeps an older text from landing after a newer one.
    const [component] = await tx
      .select()
      .from(components)
      .where(eq(components.id, componentId))
      .for('update');
    if (!component) return;
    const { repositoryId, name } = component;
    const text = component.ownerText ?? component.explanation;
    const about = await tx
      .select({
        id: files.id,
        path: files.path,
        explanation: files.explanation,
        functions: files.functions,
      })
      .from(files)
      .where(and(eq(files.componentId, componentId), or(ne(files.explanation, ''), ne(files.functions, []))));
    const rows = [
      ...(text ? [{ fileId: null, names: name, text }] : []),
      ...about.flatMap((file) => [
        ...(file.explanation
          ? [{ fileId: file.id, names: `${file.path} ${words(file.path)}`, text: file.explanation }]
          : []),
        ...file.functions.map((one) => ({
          fileId: file.id,
          startLine: one.startLine,
          // The answer shows these lines, and a whole class would fill it.
          endLine: Math.min(one.endLine, one.startLine + MOST_LINES - 1),
          names: `${file.path} ${one.name} ${words(file.path)} ${words(one.name)}`,
          text: `${words(one.name)}: ${one.text}`,
        })),
      ]),
    ];
    await tx.delete(chunks).where(eq(chunks.componentId, componentId));
    for (let at = 0; at < rows.length; at += 1000)
      await tx
        .insert(chunks)
        .values(rows.slice(at, at + 1000).map((row) => ({ ...row, repositoryId, componentId })));
  });
}

/** Finishes what a stop or a new search model left without meaning. Maps still being built do that themselves. */
export async function embedGaps(db: Db, signal: AbortSignal): Promise<void> {
  const ready = await db
    .selectDistinct({ id: repositories.id })
    .from(repositories)
    .innerJoin(chunks, eq(chunks.repositoryId, repositories.id))
    .where(and(inArray(repositories.status, ['ready', 'stale']), isNull(chunks.embedding)));
  for (const { id } of ready) await embedMissing(db, { repositoryId: id }, signal);
}
