import type { Place, Snippet } from 'shared/api';
import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { components, connections, files, symbols } from '../db/schema.ts';
import { isTest } from '../facts/read.ts';
import type { FoundChunk } from './search.ts';

const MOST_SNIPPETS = 8;
/** About 3,500 tokens of code, so an answer stays cheap for the agent that reads it. */
const CODE_CHARACTERS = 12_000;
/** The best file is given whole up to this size: what a question is about is often next to what it names. */
const WHOLE_FILE = 5000;
/** A function up to this long is given whole. Of longer ones only the piece that was found. */
const WHOLE_LINES = 80;
/** Pieces that score below this share of the best one are filler. */
const FILLER = 0.75;
const MOST_FUNCTIONS = 24;
const MOST_PLACES = 10;
const MOST_MENTIONS = 12;
const MOST_CALLS = 8;
const MOST_CONSTANTS = 12;
const LINE_CHARACTERS = 160;

type Range = { startLine: number; endLine: number };
type Named = Range & { name: string; id: string; fileId: string };
type File = {
  id: string;
  path: string;
  content: string;
  about: string;
  component: string | null;
  symbols: Named[];
};

const overlap = (a: Range, b: Range): boolean => a.startLine <= b.endLine && b.startLine <= a.endLine;
const linesOf = (code: string): number => code.split('\n').length;

async function readFiles(db: Db, ids: string[]): Promise<Map<string, File>> {
  if (ids.length === 0) return new Map();
  const [rows, named] = await Promise.all([
    db
      .select({
        id: files.id,
        path: files.path,
        content: files.content,
        about: files.explanation,
        component: components.name,
      })
      .from(files)
      .leftJoin(components, eq(components.id, files.componentId))
      .where(inArray(files.id, ids)),
    db.select().from(symbols).where(inArray(symbols.fileId, ids)).orderBy(asc(symbols.startLine)),
  ]);
  return new Map(
    rows.map((row) => [row.id, { ...row, symbols: named.filter((symbol) => symbol.fileId === row.id) }]),
  );
}

/** Grows a piece so it doesn't start or stop inside a function. */
function wholeFunctions(piece: Range, own: Named[]): Range {
  const fits = own.filter((one) => overlap(one, piece) && one.endLine - one.startLine < WHOLE_LINES);
  return {
    startLine: Math.min(piece.startLine, ...fits.map((one) => one.startLine)),
    endLine: Math.max(piece.endLine, ...fits.map((one) => one.endLine)),
  };
}

const namesIn = (range: Range, own: Named[]): string =>
  own
    .filter((one) => overlap(one, range))
    .slice(0, 3)
    .map((one) => one.name)
    .join(', ');

/** The code to show, best first, and where to look next. `others` also has weaker finds, of which only the place is told. */
export async function makeSnippets(
  db: Db,
  found: FoundChunk[],
  others: FoundChunk[],
  component: string,
  question = '',
): Promise<{ snippets: Snippet[]; constants: Place[]; more: Place[] }> {
  const read = await readFiles(db, [...new Set([...found, ...others].map((chunk) => chunk.fileId))]);
  const rangeOf = ({ startLine, code }: FoundChunk): Range => ({
    startLine,
    endLine: startLine + linesOf(code) - 1,
  });
  const good = found.filter((chunk) => chunk.score >= (found[0]?.score ?? 0) * FILLER);
  // Imports share many words with a question and answer none.
  const useful = good.filter((chunk) => {
    const own = read.get(chunk.fileId)?.symbols ?? [];
    const lines = chunk.code.split('\n').filter((line) => line.trim());
    if (
      lines.filter((line) => /^\s*(import|from|export \* from|\} from)\b/.test(line)).length <
      lines.length / 3
    )
      return true;
    return own.length === 0 || own.some((one) => overlap(one, rangeOf(chunk)));
  });

  const picked: (Range & { file: File })[] = [];
  for (const chunk of useful.length > 0 ? useful : good) {
    const file = read.get(chunk.fileId);
    if (!file) continue;
    const small = picked.length === 0 && file.content.length <= WHOLE_FILE;
    const range = small
      ? { startLine: 1, endLine: linesOf(file.content.trimEnd()) }
      : wholeFunctions(rangeOf(chunk), file.symbols);
    const same = picked.find(
      (one) => one.file === file && one.startLine <= range.endLine + 1 && range.startLine <= one.endLine + 1,
    );
    if (same) {
      same.startLine = Math.min(same.startLine, range.startLine);
      same.endLine = Math.max(same.endLine, range.endLine);
    } else if (picked.length < MOST_SNIPPETS) picked.push({ ...range, file });
  }

  const snippets: Snippet[] = [];
  const shown: (Range & { fileId: string })[] = [];
  let room = CODE_CHARACTERS;
  for (const { file, startLine, endLine } of picked) {
    if (room < 200) break;
    const all = file.content
      .split('\n')
      .slice(startLine - 1, endLine)
      .join('\n');
    // Cut at a line end, and never through an emoji: Postgres refuses half a character.
    const code =
      all.length <= room
        ? all
        : all
            .slice(0, room)
            .replace(/\n[^\n]*$/, '')
            .toWellFormed();
    snippets.push({
      fileId: file.id,
      path: file.path,
      startLine,
      code,
      ...(file.about ? { about: file.about } : {}),
      ...(file.component && file.component !== component ? { component: file.component } : {}),
    });
    shown.push({ fileId: file.id, startLine, endLine: startLine + linesOf(code) - 1 });
    room -= code.length;
  }

  const hidden = (file: File, range: Range): boolean =>
    !shown.some(
      (one) => one.fileId === file.id && one.startLine <= range.startLine && one.endLine >= range.endLine,
    );
  const shownFiles = new Set(shown.map((one) => one.fileId));
  const rest = [...shownFiles]
    .flatMap((id) => {
      const file = read.get(id);
      return (
        file?.symbols.filter((one) => hidden(file, one)).map((one) => ({ ...one, path: file.path })) ?? []
      );
    })
    .sort((a, b) => b.endLine - b.startLine - (a.endLine - a.startLine))
    .slice(0, MOST_FUNCTIONS)
    .sort((a, b) => a.path.localeCompare(b.path) || a.startLine - b.startLine)
    .map(({ path, name, startLine, endLine }) => ({ path, startLine, endLine, name }));
  const further: Place[] = [];
  for (const chunk of others) {
    const file = read.get(chunk.fileId);
    if (!file || shownFiles.has(file.id) || further.length >= MOST_PLACES) continue;
    const range = wholeFunctions(rangeOf(chunk), file.symbols);
    if (hidden(file, range) && !further.some((one) => one.path === file.path))
      further.push({ path: file.path, ...range, name: namesIn(range, file.symbols) });
  }
  const stems = (question.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((one) => one.slice(0, 5));
  const constants = snippets
    .filter((one, i) => snippets.findIndex(({ fileId }) => fileId === one.fileId) === i)
    .flatMap(({ fileId }) => {
      const file = read.get(fileId);
      const code = snippets.flatMap((one) => (one.fileId === fileId ? [one.code] : [])).join('\n');
      if (!file) return [];
      return readConstants(file).filter(
        (one) =>
          hidden(file, one) &&
          (new RegExp(`\\b${one.name}\\b`).test(code) ||
            one.name
              .toLowerCase()
              .split('_')
              .some((part) => part.length > 3 && stems.includes(part.slice(0, 5)))),
      );
    })
    .slice(0, MOST_CONSTANTS);
  const calls = await readCalls(
    db,
    [...shownFiles]
      .flatMap((id) => read.get(id)?.symbols ?? [])
      .filter((one) => shown.some((range) => range.fileId === one.fileId && overlap(one, range)))
      .map((one) => one.id),
    [...shownFiles],
  );
  const known = [...rest, ...further];
  const linked = calls
    .filter((one) => !known.some((place) => place.path === one.path && overlap(place, one)))
    .slice(0, MOST_CALLS);
  return { snippets, constants, more: [...known, ...linked] };
}

/** Functions of other files that call these or are called by them, the most connected first. */
async function readCalls(db: Db, ids: string[], shown: string[]): Promise<Place[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.execute<Place>(sql`
    select ${files.path} as path, s.name, s.start_line as "startLine", s.end_line as "endLine"
    from (select case when ${inArray(connections.fromSymbolId, ids)} then ${connections.toSymbolId} else ${connections.fromSymbolId} end as id, count(*) as links
      from ${connections} where ${connections.kind} = 'call' and (${inArray(connections.fromSymbolId, ids)} or ${inArray(connections.toSymbolId, ids)}) group by 1) near
    join symbols s on s.id = near.id join ${files} on ${files.id} = s.file_id
    where ${notInArray(files.id, shown)} order by near.links desc, ${files.path}, s.start_line limit 30`);
  return rows.filter((row) => !isTest(row.path));
}

/** `MAX_FILE = 100`, at the start of a line: limits and defaults stand apart from the code that uses them. */
const readConstants = (file: File): Place[] =>
  file.content.split('\n').flatMap((text, i) => {
    const name = /^(?:export )?(?:const |let )?([A-Z][A-Z\d_]{2,})\b(?:, [A-Z\d_]+)*[^=\n]*=(?!=)/.exec(
      text,
    )?.[1];
    return name
      ? [
          {
            path: file.path,
            startLine: i + 1,
            endLine: i + 1,
            name,
            code: text.slice(0, LINE_CHARACTERS).toWellFormed(),
          },
        ]
      : [];
  });

/** Every line that uses a name from the question, so "what calls X" gets the callers. Product code first. */
export async function findMentions(db: Db, repositoryId: string, asked: string[]): Promise<Place[]> {
  if (asked.length === 0) return [];
  asked = asked.map((name) => name.toLowerCase());
  /** `limit` of `locks.limit`. */
  const last = (name: string): string => name.split('.').at(-1) ?? name;
  // Product names such as "WhatsApp" look like code too, and are on every other line.
  const defined = await db
    .select({ name: sql<string>`lower(${symbols.name})` })
    .from(symbols)
    .where(
      and(eq(symbols.repositoryId, repositoryId), inArray(sql`lower(${symbols.name})`, asked.map(last))),
    );
  const names = asked.filter((name) => name.includes('_') || defined.some((one) => one.name === last(name)));
  if (names.length === 0) return [];
  const rows = await db
    .select({ id: files.id })
    .from(files)
    .where(
      and(
        eq(files.repositoryId, repositoryId),
        sql`exists (select 1 from unnest(${sql.param(names)}::text[]) as asked (name) where strpos(lower(${files.content}), asked.name) > 0)`,
      ),
    )
    .orderBy(asc(files.path))
    .limit(200);
  const read = await readFiles(
    db,
    rows.map((row) => row.id),
  );
  const word = new RegExp(
    `(?<![\\p{L}\\p{N}_$])(?:${names.map((name) => RegExp.escape(name)).join('|')})(?![\\p{L}\\p{N}_$])`,
    'iu',
  );
  const places = [...read.values()].flatMap((file) =>
    file.content.split('\n').flatMap((text, i): Place[] => {
      const line = i + 1;
      if (!word.test(text) || /^\s*(import|from)\b/.test(text)) return [];
      // Where it is made is not a use, and the answer shows that already.
      if (file.symbols.some((one) => one.startLine === line && word.test(one.name))) return [];
      const around = file.symbols.findLast((one) => one.startLine <= line && line <= one.endLine);
      return [
        {
          path: file.path,
          startLine: line,
          endLine: line,
          name: around?.name ?? '',
          code: text.trim().slice(0, LINE_CHARACTERS).toWellFormed(),
        },
      ];
    }),
  );
  return places
    .sort((a, b) => Number(isTest(a.path)) - Number(isTest(b.path)) || a.path.localeCompare(b.path))
    .slice(0, MOST_MENTIONS);
}
