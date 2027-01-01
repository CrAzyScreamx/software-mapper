import type { Lookup, Place, SearchHit, Snippet } from 'shared/api';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { components, lookups } from '../db/schema.ts';
import { hideSecrets } from '../facts/secrets.ts';
import { readUses } from '../maps/links.ts';
import { NO_CODE } from '../maps/store.ts';
import { codeNames, readUnknown, search } from './search.ts';
import { findMentions, makeSnippets } from './snippets.ts';

const EXPLANATION_CHARACTERS = 4000;
const MOST_NAMES = 20;
const MOST_OTHERS = 3;
const OTHER_CHARACTERS = 300;
/** With more of the question's words found than this, a missing one is only another way to say it. */
const WELL_COVERED = 0.35;
const KEPT_LOOKUPS = 200;

type Row = typeof lookups.$inferSelect;
const toLookup = (row: Row): Lookup => ({
  id: row.id,
  question: row.question,
  askedAt: row.askedAt.toISOString(),
  answer: row.answer,
  closest: row.closest,
});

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
    const [own] = await db.select().from(components).where(eq(components.id, match.componentId));
    const { uses, usedBy } = await readUses(db, repositoryId, match.componentId);
    const { snippets, constants, more } = await makeSnippets(
      db,
      match.chunks,
      match.others,
      match.name,
      question,
    );
    const others = await readOthers(db, repositoryId, snippets);
    const unknown = match.share < WELL_COVERED ? await readUnknown(db, repositoryId, question) : [];
    const mentions = await findMentions(db, repositoryId, codeNames(question));
    answer = {
      componentId: match.componentId,
      name: match.name,
      // A cut through an emoji leaves half a character, which Postgres refuses.
      explanation: own
        ? warning(own) + (own.ownerText ?? own.explanation).slice(0, EXPLANATION_CHARACTERS).toWellFormed()
        : '',
      uses: uses.slice(0, MOST_NAMES),
      usedBy: usedBy.slice(0, MOST_NAMES),
      ...(others.length > 0 ? { others } : {}),
      snippets,
      ...(unknown.length > 0 ? { unknown } : {}),
      ...(mentions.length > 0 ? { mentions } : {}),
      ...(constants.length > 0 ? { constants } : {}),
      ...(more.length > 0 ? { more } : {}),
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

/** The first two sentences about each other component whose code is shown: the best guess isn't always the right one. */
async function readOthers(db: Db, repositoryId: string, snippets: Snippet[]) {
  const names = [...new Set(snippets.flatMap((snippet) => snippet.component ?? []))].slice(0, MOST_OTHERS);
  if (names.length === 0) return [];
  const rows = await db
    .select()
    .from(components)
    .where(and(eq(components.repositoryId, repositoryId), inArray(components.name, names)));
  return names.flatMap((name) => {
    const row = rows.find((one) => one.name === name);
    if (!row) return [];
    const text = row.ownerText ?? row.explanation;
    const start = /^(?:.*?[.!?](?=\s|$)\s*){1,2}/s.exec(text)?.[0] ?? text;
    return [{ id: row.id, name, explanation: start.trim().slice(0, OTHER_CHARACTERS).toWellFormed() }];
  });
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

/** Places in one file on one line: `path: 10-20 sweep, 30-41 takeover`. */
const listPlaces = (places: Place[]): string[] =>
  [...Map.groupBy(places, (place) => place.path)].map(
    ([path, own]) =>
      `${path}: ${own.map(({ startLine, endLine, name }) => `${startLine}-${endLine} ${name}`.trim()).join(', ')}`,
  );

/** What the agent reads. */
export function writeAnswer({ answer, closest }: Lookup): string {
  if (!answer) {
    const near = closest ? ` The closest component is "${closest.name}".` : '';
    return `Nothing in the map matches this question.${near} Ask in other words, or search the code yourself.`;
  }
  const lines = [`Component: ${answer.name}`];
  if (answer.unknown)
    lines.unshift(
      `Not in the mapped code: ${answer.unknown.join(', ')}. If the question is about that, this is only the closest code.`,
    );
  if (answer.explanation) lines.push(answer.explanation);
  if (answer.uses.length > 0) lines.push(`Uses: ${answer.uses.map((use) => use.name).join(', ')}`);
  if (answer.usedBy.length > 0) lines.push(`Used by: ${answer.usedBy.map((use) => use.name).join(', ')}`);
  for (const { name, explanation } of answer.others ?? [])
    lines.push(`\nAlso shown, component ${name}: ${explanation}`);
  if (answer.mentions) {
    lines.push('\nUsed at:');
    for (const { path, startLine, name, code } of answer.mentions)
      lines.push(`${path}:${startLine}${name && ` in ${name}`}: ${code ?? ''}`);
  }
  for (const { path, startLine, code, about, component } of answer.snippets) {
    const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map(([run]) => run.length + 1)));
    lines.push(
      `\n${path}:${startLine}-${startLine + code.split('\n').length - 1}${component ? ` (component: ${component})` : ''}${about ? ` ${about}` : ''}\n${fence}\n${code}\n${fence}`,
    );
  }
  if (answer.constants) {
    lines.push('\nSet elsewhere in these files:');
    for (const { path, startLine, code } of answer.constants)
      lines.push(`${path}:${startLine}: ${code ?? ''}`);
  }
  if (answer.more) lines.push('\nNot shown, may be related:', ...listPlaces(answer.more));
  return lines.join('\n');
}
