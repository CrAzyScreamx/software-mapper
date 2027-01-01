import { and, cosineDistance, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { chunks, components, connections, files } from '../db/schema.ts';
import { isTest } from '../facts/read.ts';
import { words } from './chunks.ts';
import { embedQuestion } from './embed.ts';

export type FoundChunk = { fileId: string; path: string; startLine: number; code: string; score: number };
export type Found = {
  componentId: string;
  name: string;
  score: number;
  /** How much of the question's words the best piece holds, 0 to 1. */
  share: number;
  /** The best code of the whole map: a wrong guess of the component must not hide it. */
  chunks: FoundChunk[];
  /** The best code of the whole map, without tests. */
  others: FoundChunk[];
};
type SearchResult = { match: Found | null; closest: { componentId: string; name: string } | null };

const CANDIDATES = 150;
const MOST_FILES = 5;
const MOST_OTHERS = 40;
/** Belongs to no piece, because a list in SQL can't be empty. */
const NO_ID = '00000000-0000-0000-0000-000000000000';
/** Similarity below UNRELATED is what texts have with this model that share nothing; the best pieces come near CLOSEST. */
const UNRELATED = 0.7;
const CLOSEST = 0.95;
/** Tuned with the questions in search.test.ts. */
const WEIGHT = {
  meaning: 1,
  text: 0.65,
  name: 0.5,
  neighbor: 0.1,
  test: 0.6,
};
/**
 * A match needs closeness in meaning, helped by the share of the question's words it holds. A rare word counts more,
 * and one the repository never uses the most: without that, "customer card payments" matches any customer card. Set with the test
 * questions and a real repository of 37,000 lines.
 */
const SHARED_WORDS = 0.36;
const MATCH = 0.42;
/**
 * The share of the question's words that is a match by itself. Until a repository is indexed there is nothing else to
 * go by.
 */
const MATCH_BY_WORDS = 0.6;

type Row = {
  id: string;
  componentId: string;
  fileId: string | null;
  path: string | null;
  startLine: number | null;
  names: string;
  text: string;
  /** Null until the meaning of this text was read, or without the model. */
  similarity: number | null;
  rank: number;
};

/** Words that look like they come from the code: `chargeCard`, `tax_rate`, `mailer.ts`, `Invoice.total`. */
export function codeNames(question: string): string[] {
  const found = question.match(/[\p{L}_$][\p{L}\p{N}_$]*(?:[./-][\p{L}\p{N}_$]+)*/gu) ?? [];
  return found.filter((word) => /[a-z][A-Z]|_|[./]\w/.test(word));
}

/**
 * Null when there is no search by meaning: nothing is indexed yet, so a question needn't wait for the model to load,
 * or the model doesn't work. Names and text still find the most.
 */
async function readMeaning(db: Db, repositoryId: string, question: string): Promise<number[] | null> {
  const [indexed] = await db
    .select({ id: chunks.id })
    .from(chunks)
    .where(and(eq(chunks.repositoryId, repositoryId), isNotNull(chunks.embedding)))
    .limit(1);
  if (!indexed) return null;
  return embedQuestion(question).catch((error: unknown) => {
    console.error('A question is searched by its words only:', error);
    return null;
  });
}

async function readCandidates(
  db: Db,
  repositoryId: string,
  question: string,
): Promise<{ rows: Row[]; share: Map<string, number> }> {
  const meaning = await readMeaning(db, repositoryId, question);
  const similarity = meaning
    ? sql<number | null>`1 - (${cosineDistance(chunks.embedding, meaning)})`
    : sql<number | null>`null`;
  // Any word may match; Postgres itself splits the question, so nothing in it can act as a search command.
  const asked = `${question} ${codeNames(question).map(words).join(' ')}`;
  const query = sql`replace(plainto_tsquery('english', ${asked})::text, '&', '|')::tsquery`;
  const rank = sql<number>`ts_rank_cd(${chunks.search}, ${query}, 1)`;
  const columns = {
    id: chunks.id,
    componentId: sql<string>`coalesce(${files.componentId}, ${chunks.componentId})`,
    fileId: chunks.fileId,
    path: files.path,
    startLine: chunks.startLine,
    names: chunks.names,
    // What is said about a function finds it; its code is what the answer shows.
    text: sql<string>`case when ${chunks.componentId} is null or ${chunks.startLine} is null then ${chunks.text}
      else array_to_string((string_to_array(${files.content}, chr(10)))[${chunks.startLine}:${chunks.endLine}], chr(10)) end`,
    similarity: similarity.mapWith(Number),
    rank: rank.mapWith(Number),
  };
  const onMap = and(
    eq(chunks.repositoryId, repositoryId),
    isNotNull(sql`coalesce(${files.componentId}, ${chunks.componentId})`),
  );
  const base = () => db.select(columns).from(chunks).leftJoin(files, eq(files.id, chunks.fileId));
  const [near, matching] = await Promise.all([
    meaning
      ? base()
          .where(and(onMap, isNotNull(chunks.embedding)))
          .orderBy(desc(similarity))
          .limit(CANDIDATES)
      : [],
    base()
      .where(and(onMap, sql`${chunks.search} @@ ${query}`))
      .orderBy(desc(rank))
      .limit(CANDIDATES),
  ]);
  const rows = [...new Map([...near, ...matching].map((row) => [row.id, row])).values()];
  const ids = rows.map((row) => row.id);
  const word = sql`plainto_tsquery('simple', asked.word)`;
  const own = sql`${chunks.repositoryId} = ${repositoryId}`;
  const asking = await db.execute<{ found: string[]; weight: number }>(sql`
    select array(select ${chunks.id} from ${chunks} where ${inArray(chunks.id, ids.length > 0 ? ids : [NO_ID])} and ${chunks.search} @@ ${word}) as found,
      ln((select count(*) + 2 from ${chunks} where ${own})::float8 / (select count(*) + 1 from ${chunks} where ${own} and ${chunks.search} @@ ${word})) as weight
    from unnest(tsvector_to_array(to_tsvector('english', ${question}))) as asked (word)`);
  const total = asking.rows.reduce((sum, { weight }) => sum + weight, 0);
  const share = new Map<string, number>();
  for (const { found, weight } of asking.rows)
    for (const id of found) share.set(id, (share.get(id) ?? 0) + weight / total);
  return { rows, share };
}

/** Words of the question that nothing in the repository has, in any form: it may not do what is asked. */
export async function readUnknown(db: Db, repositoryId: string, question: string): Promise<string[]> {
  const asked = [...new Set(question.toLowerCase().match(/\p{L}{3,}/gu))];
  const { rows } = await db.execute<{ word: string }>(sql`
    select word from unnest(${sql.param(asked)}::text[]) as asked (word)
    where to_tsvector('english', word) <> ''::tsvector and not exists (
      select 1 from ${chunks} where ${chunks.repositoryId} = ${repositoryId} and ${chunks.search} @@ plainto_tsquery('english', word))`);
  return rows.map((row) => row.word);
}

/** 0 for nothing in common, about 1 for the closest texts there are. */
const closenessOf = ({ similarity }: Row): number =>
  Math.max(0, ((similarity ?? 0) - UNRELATED) / (CLOSEST - UNRELATED));

/** Finds the component that answers a question, by names, text, meaning and connections. */
export async function search(db: Db, repositoryId: string, question: string): Promise<SearchResult> {
  const { rows, share: shares } = await readCandidates(db, repositoryId, question);
  const asked = codeNames(question);
  const bestRank = Math.max(...rows.map((row) => row.rank), 1e-9);
  const scored = rows.map((row) => {
    const names = ` ${row.names.toLowerCase()} `;
    const named = asked.some((asking) => {
      const name = asking.toLowerCase();
      return (
        (names.includes(` ${name} `) || names.includes(`/${name} `) || names.includes(`.${name} `)) &&
        // Names are kept whole and in words. "WhatsApp" is a word of `on_whatsapp`, but not its name.
        names.includes(` ${words(asking)} `)
      );
    });
    const meaning = closenessOf(row);
    const share = shares.get(row.id) ?? 0;
    const score =
      WEIGHT.meaning * meaning +
      // The rank only compares rows with each other, so it counts no more than the share of words found.
      WEIGHT.text * share * (0.5 + 0.5 * (row.rank / bestRank)) +
      (named ? WEIGHT.name : 0);
    return { ...row, named, share, score: row.path && isTest(row.path) ? score * WEIGHT.test : score };
  });

  const neighbors = await readNeighbors(
    db,
    scored.flatMap((row) => row.fileId ?? []),
  );
  const bestOfFile = new Map<string, number>();
  for (const row of scored)
    if (row.fileId) bestOfFile.set(row.fileId, Math.max(bestOfFile.get(row.fileId) ?? 0, row.score));
  for (const row of scored) {
    const around = [...(neighbors.get(row.fileId ?? '') ?? [])].map((id) => bestOfFile.get(id) ?? 0);
    row.score += WEIGHT.neighbor * Math.max(0, ...around);
  }
  scored.sort((a, b) => b.score - a.score);

  const groups = new Map<string, typeof scored>();
  for (const row of scored) groups.set(row.componentId, [...(groups.get(row.componentId) ?? []), row]);
  const ranked = [...groups]
    // The best piece counts most. More good pieces in one component add a little, so size alone doesn't win.
    .map(([componentId, own]) => ({
      componentId,
      own,
      score: (own[0]?.score ?? 0) + 0.2 * (own[1]?.score ?? 0) + 0.1 * (own[2]?.score ?? 0),
    }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best) return { match: null, closest: null };
  const [component] = await db
    .select({ name: components.name })
    .from(components)
    .where(eq(components.id, best.componentId));
  if (!component) return { match: null, closest: null };

  const code = best.own.filter((row) => !(row.path && isTest(row.path)));
  const closeness = Math.max(...code.map(closenessOf), 0);
  const share = Math.max(...code.map((row) => row.share), 0);
  const byWords = code.some((row) => row.similarity === null && row.share >= MATCH_BY_WORDS);
  const matched = best.own.some((row) => row.named) || byWords || closeness + SHARED_WORDS * share >= MATCH;
  if (!matched) return { match: null, closest: { componentId: best.componentId, name: component.name } };
  return {
    match: {
      componentId: best.componentId,
      name: component.name,
      score: best.score,
      share,
      chunks: await readCode(db, scored.slice(0, 40)),
      others: scored
        .slice(0, 80)
        .flatMap(({ fileId, path, startLine, text, score }) =>
          fileId && path && startLine !== null && !isTest(path)
            ? [{ fileId, path, startLine, code: text, score }]
            : [],
        )
        .slice(0, MOST_OTHERS),
    },
    closest: null,
  };
}

/** The code behind the best rows. A row about a whole file has none itself, so it brings in the start of that file. */
async function readCode(db: Db, rows: (Row & { score: number })[]): Promise<FoundChunk[]> {
  const code = new Map<string, FoundChunk>();
  for (const { id, fileId, path, startLine, text, score } of rows) {
    if (!fileId || !path) continue;
    if (startLine !== null) {
      code.set(id, { fileId, path, startLine, code: text, score });
      continue;
    }
    if (code.size >= MOST_FILES || rows.some((row) => row.fileId === fileId && row.startLine !== null))
      continue;
    const [first] = await db
      .select({ id: chunks.id, startLine: chunks.startLine, text: chunks.text })
      .from(chunks)
      .where(and(eq(chunks.fileId, fileId), isNull(chunks.componentId)))
      .orderBy(chunks.startLine)
      .limit(1);
    if (first?.startLine)
      code.set(first.id, { fileId, path, startLine: first.startLine, code: first.text, score });
  }
  return [...code.values()];
}

async function readNeighbors(db: Db, fileIds: string[]): Promise<Map<string, Set<string>>> {
  const neighbors = new Map<string, Set<string>>();
  if (fileIds.length === 0) return neighbors;
  const rows = await db
    .selectDistinct({ from: connections.fromFileId, to: connections.toFileId })
    .from(connections)
    .where(
      and(
        inArray(connections.fromFileId, fileIds),
        inArray(connections.toFileId, fileIds),
        eq(connections.certainty, 'certain'),
      ),
    );
  for (const { from, to } of rows) {
    neighbors.set(from, (neighbors.get(from) ?? new Set()).add(to));
    neighbors.set(to, (neighbors.get(to) ?? new Set()).add(from));
  }
  return neighbors;
}
