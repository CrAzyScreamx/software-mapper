import { and, asc, eq, inArray, isNotNull, isNull, ne, notExists, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { chunks, components, files, symbols } from '../db/schema.ts';
import { cutFile, words } from './chunks.ts';
import { embed } from './embed.ts';

/** The model reads about this many characters; more only makes it slower. */
const EMBEDDED_CHARACTERS = 1800;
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
            .where(and(eq(chunks.fileId, files.id), isNotNull(chunks.startLine))),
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
    .orderBy(sql`${chunks.startLine} is not null`, asc(files.path), asc(chunks.startLine));
  for (let i = 0; i < waiting.length; i += ROWS_AT_ONCE) {
    signal?.throwIfAborted();
    const ids = waiting.slice(i, i + ROWS_AT_ONCE).map((row) => row.id);
    const rows = await db
      .select({
        id: chunks.id,
        names: chunks.names,
        path: files.path,
        text: sql<string>`left(${chunks.text}, ${EMBEDDED_CHARACTERS})`,
      })
      .from(chunks)
      .leftJoin(files, eq(files.id, chunks.fileId))
      .where(inArray(chunks.id, ids));
    const vectors = await embed(
      rows.map((row) =>
        `${row.path === null ? row.names : words(row.path)}\n${row.text}`.slice(0, EMBEDDED_CHARACTERS),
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
      .select({ id: files.id, path: files.path, explanation: files.explanation })
      .from(files)
      .where(and(eq(files.componentId, componentId), ne(files.explanation, '')));
    const rows = [
      ...(text ? [{ fileId: null, names: name, text }] : []),
      ...about.map((file) => ({
        fileId: file.id,
        names: `${file.path} ${words(file.path)}`,
        text: file.explanation,
      })),
    ];
    await tx.delete(chunks).where(eq(chunks.componentId, componentId));
    for (let at = 0; at < rows.length; at += 1000)
      await tx
        .insert(chunks)
        .values(rows.slice(at, at + 1000).map((row) => ({ ...row, repositoryId, componentId })));
  });
}

/** After an edit by the owner. */
export async function indexComponent(db: Db, repositoryId: string, componentId: string): Promise<void> {
  await saveTexts(db, componentId);
  await embedMissing(db, { repositoryId, componentId });
}
