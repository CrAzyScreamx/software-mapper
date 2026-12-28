import { and, eq, isNotNull, ne, notExists } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { chunks, components, files, symbols } from '../db/schema.ts';
import { cutFile, words } from './chunks.ts';
import { embed } from './embed.ts';

/** The model reads about this many characters; more only makes it slower. */
const EMBEDDED_CHARACTERS = 1800;

/** Makes every file without search data searchable. Changed files lose theirs when they are saved. */
export async function indexFiles(
  db: Db,
  repositoryId: string,
  signal: AbortSignal,
  onProgress: (share: number) => Promise<void>,
): Promise<void> {
  const waiting = await db
    .select({ id: files.id, path: files.path })
    .from(files)
    .where(
      and(
        eq(files.repositoryId, repositoryId),
        notExists(
          db
            .select({ id: chunks.id })
            .from(chunks)
            .where(and(eq(chunks.fileId, files.id), isNotNull(chunks.startLine))),
        ),
      ),
    )
    .orderBy(files.path);
  for (const [i, file] of waiting.entries()) {
    signal.throwIfAborted();
    const [row] = await db.select({ content: files.content }).from(files).where(eq(files.id, file.id));
    if (!row) continue;
    const known = await db.select().from(symbols).where(eq(symbols.fileId, file.id));
    const pieces = cutFile(file.path, row.content, known);
    const vectors = await embed(
      pieces.map((piece) => `${words(file.path)}\n${piece.text}`.slice(0, EMBEDDED_CHARACTERS)),
      signal,
    );
    if (pieces.length > 0)
      await db.insert(chunks).values(
        pieces.map((piece, at) => ({
          ...piece,
          repositoryId,
          fileId: file.id,
          embedding: vectors[at] ?? null,
        })),
      );
    if (i % 10 === 0) await onProgress(i / waiting.length);
  }
}

/** Makes a component's explanation searchable, the owner's words if there are any, and what is said about its files. */
export async function indexComponent(db: Db, componentId: string): Promise<void> {
  const [component] = await db.select().from(components).where(eq(components.id, componentId));
  if (!component) return;
  const text = component.ownerText ?? component.explanation;
  const about = await db
    .select({ id: files.id, path: files.path, explanation: files.explanation })
    .from(files)
    .where(and(eq(files.componentId, componentId), ne(files.explanation, '')));
  const rows = [
    ...(text ? [{ fileId: null, names: component.name, text }] : []),
    ...about.map((file) => ({
      fileId: file.id,
      names: `${file.path} ${words(file.path)}`,
      text: file.explanation,
    })),
  ];
  const vectors = await embed(rows.map((row) => `${row.fileId ? words(row.names) : row.names}\n${row.text}`));
  await db.transaction(async (tx) => {
    // The lock keeps an older text from landing after a newer one.
    const [now] = await tx.select().from(components).where(eq(components.id, componentId)).for('update');
    if (!now || (now.ownerText ?? now.explanation) !== text) return;
    await tx.delete(chunks).where(eq(chunks.componentId, componentId));
    const { repositoryId } = now;
    if (rows.length > 0)
      await tx
        .insert(chunks)
        .values(
          rows.map((row, at) => ({ ...row, repositoryId, componentId, embedding: vectors[at] ?? null })),
        );
  });
}
