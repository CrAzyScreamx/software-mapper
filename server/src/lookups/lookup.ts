import type { Lookup, SearchHit, Snippet } from 'shared/api';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { components, lookups } from '../db/schema.ts';
import { hideSecrets } from '../facts/secrets.ts';
import { readLinks } from '../maps/links.ts';
import { NO_CODE } from '../maps/store.ts';
import { search } from './search.ts';
import type { FoundChunk } from './search.ts';

const MOST_SNIPPETS = 4;
/** About 2,500 tokens of code, so an answer stays cheap for the agent that reads it. */
const CODE_CHARACTERS = 8000;
const EXPLANATION_CHARACTERS = 4000;
const MOST_NAMES = 20;
const KEPT_LOOKUPS = 200;

type Row = typeof lookups.$inferSelect;
const toLookup = (row: Row): Lookup => ({
  id: row.id,
  question: row.question,
  askedAt: row.askedAt.toISOString(),
  answer: row.answer,
  closest: row.closest,
});

/** The best pieces within the size limit. The last one is cut at a line end if it doesn't fit. */
function pickSnippets(found: FoundChunk[]): Snippet[] {
  const best = found[0]?.score ?? 0;
  const snippets: Snippet[] = [];
  let room = CODE_CHARACTERS;
  for (const { fileId, path, startLine, code, score } of found.slice(0, MOST_SNIPPETS)) {
    if (score < best / 2 || room < 200) break;
    const text =
      code.length <= room
        ? code
        : code
            .slice(0, room)
            .replace(/\n[^\n]*$/, '')
            .toWellFormed();
    snippets.push({ fileId, path, startLine, code: text });
    room -= text.length;
  }
  return snippets;
}

/** Said first in an answer whose text is not about the code as it is now. */
function warning(row: typeof components.$inferSelect): string {
  if (row.codeHash === NO_CODE)
    return 'The code of this component is gone from the repository. This is what was written about it:\n';
  const writtenFor = row.ownerText === null ? row.explainedHash : row.ownerSawHash;
  return writtenFor !== null && writtenFor !== row.codeHash
    ? 'The code changed after this was written, so check it against the code:\n'
    : '';
}

/** Answers an agent's question and keeps exactly what it got. */
export async function answerQuestion(db: Db, repositoryId: string, asked: string): Promise<Lookup> {
  // A question can hold a pasted key. It must not end up in the history.
  const question = hideSecrets(asked.replaceAll('\0', ' '));
  const { match, closest } = await search(db, repositoryId, question);
  let answer: Lookup['answer'] = null;
  if (match) {
    const all = await db.select().from(components).where(eq(components.repositoryId, repositoryId));
    const names = new Map(all.map((row) => [row.id, row.name]));
    const links = await readLinks(db, repositoryId);
    const named = (ids: string[]) =>
      ids.slice(0, MOST_NAMES).map((id) => ({ id, name: names.get(id) ?? '' }));
    const own = all.find((row) => row.id === match.componentId);
    answer = {
      componentId: match.componentId,
      name: match.name,
      // A cut through an emoji leaves half a character, which Postgres refuses.
      explanation: own
        ? warning(own) + (own.ownerText ?? own.explanation).slice(0, EXPLANATION_CHARACTERS).toWellFormed()
        : '',
      uses: named(links.filter((link) => link.from === match.componentId).map((link) => link.to)),
      usedBy: named(links.filter((link) => link.to === match.componentId).map((link) => link.from)),
      snippets: pickSnippets(match.chunks),
    };
  }
  const [saved] = await db.insert(lookups).values({ repositoryId, question, answer, closest }).returning();
  if (!saved) throw new Error('The lookup was not saved.');
  // Agents can ask without end, and older ones are never shown.
  await db
    .delete(lookups)
    .where(
      and(
        eq(lookups.repositoryId, repositoryId),
        sql`${lookups.askedAt} < (select asked_at from lookups kept where kept.repository_id = ${repositoryId} order by asked_at desc offset ${KEPT_LOOKUPS - 1} limit 1)`,
      ),
    );
  return toLookup(saved);
}

/** For the question box in the web app. Not kept. */
export async function findHit(db: Db, repositoryId: string, question: string): Promise<SearchHit> {
  const { match } = await search(db, repositoryId, question.replaceAll('\0', ' '));
  return match && { componentId: match.componentId, fileId: match.chunks[0]?.fileId ?? null };
}

export async function readLookups(db: Db, repositoryId: string): Promise<Lookup[]> {
  const rows = await db
    .select()
    .from(lookups)
    .where(eq(lookups.repositoryId, repositoryId))
    .orderBy(desc(lookups.askedAt))
    .limit(KEPT_LOOKUPS);
  return rows.map(toLookup);
}

/** What the agent reads. */
export function writeAnswer({ answer, closest }: Lookup): string {
  if (!answer) {
    const near = closest ? ` The closest component is "${closest.name}".` : '';
    return `Nothing in the map matches this question.${near} Ask in other words, or search the code yourself.`;
  }
  const lines = [`Component: ${answer.name}`];
  if (answer.explanation) lines.push(answer.explanation);
  if (answer.uses.length > 0) lines.push(`Uses: ${answer.uses.map((use) => use.name).join(', ')}`);
  if (answer.usedBy.length > 0) lines.push(`Used by: ${answer.usedBy.map((use) => use.name).join(', ')}`);
  for (const { path, startLine, code } of answer.snippets) {
    const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map(([run]) => run.length + 1)));
    lines.push(
      `\n${path}:${startLine}-${startLine + code.split('\n').length - 1}\n${fence}\n${code}\n${fence}`,
    );
  }
  return lines.join('\n');
}
