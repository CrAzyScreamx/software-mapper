/**
 * Scores lookups on a real map: `pnpm eval <folder> [tune|check]`.
 *
 * The folder holds `*.jsonl` with questions and the lines that answer them. `DATABASE_URL` must be a copy of a database
 * with one map, because every question is saved there. Tune on the even questions only ("tune"); the odd ones ("check")
 * tell whether a change helps questions it was not made for.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { eq } from 'drizzle-orm';
import { connect } from '../db/client.ts';
import { files, repositories } from '../db/schema.ts';
import { env } from '../env.ts';
import { answerQuestion, writeAnswer } from './lookup.ts';

type Question = {
  id: string;
  kind: string;
  q: string;
  /** Each need is met by any one of its places. None at all: the repository doesn't have what is asked. */
  needs: { path: string; line: string }[][];
};
/** shown: the code is in the answer. listed: only its path and lines. file: only its file. */
type Result = 'shown' | 'listed' | 'file' | 'missed' | 'warned' | 'not warned';

const { positionals } = parseArgs({ allowPositionals: true });
const [folder = '', part = 'all'] = positionals;
const questions = readdirSync(folder)
  .filter((name) => name.endsWith('.jsonl') && !name.startsWith('results'))
  .flatMap((name) => readFileSync(join(folder, name), 'utf8').split('\n'))
  .filter((line) => line.trim())
  .map((line) => JSON.parse(line) as Question)
  .filter(({ id }) => part === 'all' || (Number(id.slice(1)) % 2 === 0) === (part === 'tune'));

const { db, pool } = connect(env.DATABASE_URL);
const [repository] = await db.select({ id: repositories.id }).from(repositories);
if (!repository) throw new Error('This database has no map.');
const contents = new Map(
  (
    await db
      .select({ path: files.path, content: files.content, componentId: files.componentId })
      .from(files)
      .where(eq(files.repositoryId, repository.id))
  ).map((file) => [file.path, { lines: file.content.split('\n'), componentId: file.componentId }]),
);
const LEVELS: Result[] = ['missed', 'file', 'listed', 'shown'];

const rows: {
  id: string;
  kind: string;
  q: string;
  result: Result;
  warned: boolean;
  /** A component that holds an answer is explained, as the best guess or as another one shown. */
  component: boolean;
  size: number;
  ms: number;
  got: string[];
}[] = [];
for (const { id, kind, q, needs } of questions) {
  const start = performance.now();
  const lookup = await answerQuestion(db, repository.id, q);
  const ms = performance.now() - start;
  const { answer } = lookup;
  const code = [
    ...(answer?.snippets ?? []).map((one) => ({
      ...one,
      endLine: one.startLine + one.code.split('\n').length - 1,
    })),
    ...(answer?.mentions ?? []),
    ...(answer?.constants ?? []),
  ];
  const levelOf = (place: { path: string; line: string }): number => {
    // A kind of file that isn't mapped, such as YAML. People ask about those too, so it counts as missed.
    if (!contents.has(place.path)) return 0;
    const at = (contents.get(place.path)?.lines.findIndex((line) => line.includes(place.line)) ?? -1) + 1;
    if (at === 0) throw new Error(`${id}: "${place.line}" is not in ${place.path}`);
    const holds = (one: { path: string; startLine: number; endLine: number }): boolean =>
      one.path === place.path && one.startLine <= at && at <= one.endLine;
    if (code.some(holds)) return 3;
    if (answer?.more?.some(holds)) return 2;
    return [...code, ...(answer?.more ?? [])].some((one) => one.path === place.path) ? 1 : 0;
  };
  const warned = !answer || Boolean(answer.unknown);
  const level = Math.min(...needs.map((need) => Math.max(...need.map(levelOf))));
  rows.push({
    id,
    kind,
    q,
    result: needs.length === 0 ? (warned ? 'warned' : 'not warned') : (LEVELS[level] ?? 'missed'),
    warned,
    component: needs
      .flat()
      .some(({ path }) =>
        [answer?.componentId, ...(answer?.others ?? []).map(({ id }) => id)].includes(
          contents.get(path)?.componentId ?? '',
        ),
      ),
    size: writeAnswer(lookup).length,
    ms,
    got: [...new Set(code.map((one) => `${one.path}:${one.startLine}-${one.endLine}`))],
  });
}
await pool.end();

const percent = (part: number, all: number): string => `${Math.round((100 * part) / Math.max(all, 1))}%`;
const summary = Object.fromEntries(
  [
    ...Map.groupBy(
      [...rows, ...rows.filter((row) => row.kind !== 'absent').map((row) => ({ ...row, kind: 'ALL REAL' }))],
      (row) => row.kind,
    ),
  ].map(([kind, own]) => {
    const share = (...results: Result[]): string =>
      percent(own.filter((row) => results.includes(row.result)).length, own.length);
    return [
      kind,
      {
        count: own.length,
        shown: share('shown'),
        'or listed': share('shown', 'listed'),
        'right file': share('shown', 'listed', 'file'),
        'right component': percent(own.filter((row) => row.component).length, own.length),
        warned: percent(own.filter((row) => row.warned).length, own.length),
        characters: Math.round(own.reduce((sum, row) => sum + row.size, 0) / own.length),
        ms: Math.round(own.reduce((sum, row) => sum + row.ms, 0) / own.length),
      },
    ];
  }),
);
console.table(summary);
writeFileSync(join(folder, `results-${part}.json`), JSON.stringify(rows, null, 1));
process.exit(0);
