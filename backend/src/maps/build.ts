import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { checkVersion, CLAUDE } from '../claude/run.ts';
import type { ClaudeCommand } from '../claude/run.ts';
import type { Db } from '../db/client.ts';
import { builds, components, connections, files, symbols, systems } from '../db/schema.ts';
import { isCode } from '../facts/files.ts';
import { isTest } from '../facts/read.ts';
import type { Facts } from '../facts/read.ts';
import { readApart } from '../facts/reader.ts';
import { newestBuild, NoRetry } from '../jobs/queue.ts';
import { embedMissing, saveChunks, saveTexts } from '../lookups/index.ts';
import { getClaudeAccess } from '../settings/service.ts';
import { ask, makeAsker } from './ask.ts';
import type { Asker } from './ask.ts';
import {
  describedIn,
  explainAnswer,
  explainRequest,
  MOST_FUNCTIONS,
  NO_EXPLANATION,
  pickFiles,
} from './explain.ts';
import type { ExplainInput } from './explain.ts';
import { checkGrouping, groupAnswer, groupRequest, makeUnits, shortPath } from './group.ts';
import type { Grouping } from './group.ts';
import { readCallers, readOutside, readUses } from './links.ts';
import { LimitReached, settleLost } from './spend.ts';
import { hasGrouping, refreshComponents, saveFacts, saveGrouping } from './store.ts';

export type BuildInput = {
  db: Db;
  repositoryId: string;
  dir: string;
  commit: string;
  signal: AbortSignal;
  /** Tests put a fake Claude here. */
  claude?: ClaudeCommand;
};

const AT_ONCE = 3;
const READ = 10;
const GROUPED = 15;
const EXPLAINED = 70;

type Progress = Partial<
  Pick<
    typeof builds.$inferInsert,
    'state' | 'percent' | 'minutesLeft' | 'error' | 'finishedAt' | 'commit' | 'weeklyUse'
  >
>;

/** A stopped run may still be saving its last answers. The next one for that repository waits for it. */
const running = new Map<string, Promise<void>>();

/**
 * Makes the map, or brings it up to date. Both are the same work: read everything again, which is free, then ask
 * Claude only for what is missing or changed. That is also why continuing never pays twice.
 */
export async function runBuild(input: BuildInput): Promise<void> {
  const before = running.get(input.repositoryId);
  const run = (before ?? Promise.resolve()).catch(() => undefined).then(() => build(input));
  running.set(input.repositoryId, run);
  try {
    await run;
  } finally {
    if (running.get(input.repositoryId) === run) running.delete(input.repositoryId);
  }
}

export const runUpdate = runBuild;

async function build({ db, repositoryId, dir, commit, signal, claude = CLAUDE }: BuildInput): Promise<void> {
  signal.throwIfAborted();
  const row = await newestBuild(db, repositoryId);
  if (!row) throw new Error('There is no build to run.');
  /** Leaves the state alone once the build was stopped, because the owner's word goes first. */
  const update = async (values: Progress): Promise<void> => {
    signal.throwIfAborted();
    await db
      .update(builds)
      .set({
        ...values,
        // A continued build does the first steps again, which must not look like going back.
        ...(values.percent === undefined
          ? {}
          : { percent: sql`greatest(${builds.percent}, ${values.percent}::int)` }),
      })
      .where(and(eq(builds.id, row.id), ne(builds.state, 'stopped')));
  };

  await settleLost(db, repositoryId);
  // The weekly use may be from days ago. The first call brings it up to date.
  await update({ state: 'reading', commit, weeklyUse: null, minutesLeft: null, error: null });
  await checkVersion(claude, signal);
  const facts = await readApart('facts', dir, signal);
  if (!facts.files.some((file) => file.code && isCode(file.path)))
    throw new Error('This repository has no TypeScript, JavaScript or Python code to map.');
  await update({ percent: READ });

  const asker = makeAsker(db, row.id, claude, signal);
  try {
    if (await hasGrouping(db, repositoryId)) {
      await db.transaction(async (tx) => {
        await saveFacts(tx, repositoryId, facts);
        await refreshComponents(tx, repositoryId);
      });
    } else {
      await update({ state: 'grouping' });
      await db.transaction((tx) => saveFacts(tx, repositoryId, facts));
      await group(asker, repositoryId, facts);
    }
    await update({ state: 'explaining', percent: GROUPED });
    // Names and text come first, so lookups work while the rest goes on. Reading the meaning can take an hour.
    await saveChunks(db, repositoryId, signal);
    await saveMissingTexts(db, repositoryId, signal);
    await explainAll(asker, repositoryId, update);
    await update({ state: 'indexing', percent: EXPLAINED, minutesLeft: null });
    const started = Date.now();
    await embedMissing(db, { repositoryId }, signal, (done, all) =>
      update({
        percent: Math.round(EXPLAINED + (99 - EXPLAINED) * (done / all)),
        minutesLeft: minutesLeft(started, done, all - done),
      }),
    );
    await update({ state: 'done', percent: 100, minutesLeft: null, finishedAt: new Date() });
  } catch (error) {
    if (!(error instanceof LimitReached)) throw error;
    await update({ state: 'limit', minutesLeft: null, error: error.message, finishedAt: new Date() });
  } finally {
    asker.close();
    await db
      .update(components)
      .set({ state: 'waiting' })
      .where(and(eq(components.repositoryId, repositoryId), eq(components.state, 'explaining')));
  }
}

const minutesLeft = (started: number, done: number, left: number): number =>
  Math.ceil(((Date.now() - started) / done) * (left / 60_000));

async function group(asker: Asker, repositoryId: string, facts: Facts): Promise<void> {
  const units = makeUnits(facts.files);
  const only = units[0];
  if (units.length === 1 && only) {
    const alone: Grouping = [
      {
        name: 'Code',
        explanation: 'All code of this repository.',
        components: [{ name: shortPath(only.path, 60), units }],
      },
    ];
    await asker.db.transaction(async (tx) => {
      await saveGrouping(tx, repositoryId, alone);
      await refreshComponents(tx, repositoryId);
    });
    return;
  }
  const uses = facts.connections.filter((connection) => connection.certainty === 'certain');
  const checked = groupAnswer.transform((answer, context) => {
    const grouping = checkGrouping(answer, units);
    if (grouping) return grouping;
    context.addIssue('Too many parts are missing.');
    return [];
  });
  const done = await ask(asker, groupRequest(units, uses), checked, async (tx, grouping) => {
    await saveGrouping(tx, repositoryId, grouping);
    await refreshComponents(tx, repositoryId);
  });
  // Every try is paid for, so only the owner may ask for more.
  if (!done) throw new NoRetry('Claude gave no usable grouping for this repository.');
}

/** After a crash between saving an explanation and making it searchable. */
async function saveMissingTexts(db: Db, repositoryId: string, signal: AbortSignal): Promise<void> {
  const rows = await db
    .select({ id: components.id })
    .from(components)
    .where(
      and(
        eq(components.repositoryId, repositoryId),
        sql`coalesce(${components.ownerText}, ${components.explanation}) <> ''`,
        sql`not exists (select 1 from chunks where chunks.component_id = ${components.id} and chunks.file_id is null and chunks.text = coalesce(${components.ownerText}, ${components.explanation}))`,
      ),
    );
  for (const { id } of rows) {
    signal.throwIfAborted();
    await saveTexts(db, id);
  }
}

async function explainAll(
  asker: Asker,
  repositoryId: string,
  update: (values: Progress) => Promise<void>,
): Promise<void> {
  const { db, signal } = asker;
  const [count] = await db
    .select({ all: sql<number>`count(*)::int` })
    .from(components)
    .where(eq(components.repositoryId, repositoryId));
  const rows = await db
    .select({ id: components.id, codeHash: components.codeHash })
    .from(components)
    .where(and(eq(components.repositoryId, repositoryId), ne(components.state, 'done')))
    .orderBy(desc(components.lines));
  const own = await db
    .select({ id: files.componentId, path: files.path })
    .from(files)
    .where(eq(files.repositoryId, repositoryId));
  const withCode = new Set(own.filter((file) => !isTest(file.path)).map((file) => file.id));
  const total = count?.all ?? rows.length;
  const started = Date.now();
  let finished = 0;
  let active = 0;
  let problem: unknown;

  const work = async (waiting: typeof rows): Promise<void> => {
    for (;;) {
      // With little money left, calls that hold it block each other. One at a time still gets the most out of it.
      const next = problem === undefined ? waiting.shift() : undefined;
      if (!next) return;
      try {
        signal.throwIfAborted();
        await explain(asker, repositoryId, next.id, next.codeHash);
        finished++;
        const left = rows.length - finished;
        await update({
          percent: Math.round(GROUPED + (EXPLAINED - GROUPED) * (1 - left / total)),
          minutesLeft: minutesLeft(started, finished, left),
        });
      } catch (error) {
        if (error instanceof LimitReached && active > 1 && problem === undefined) {
          waiting.unshift(next);
          return;
        }
        problem ??= error;
        return;
      }
    }
  };
  const code = rows.filter((row) => withCode.has(row.id));
  const tests = rows.filter((row) => !withCode.has(row.id));
  // Only an answer says how much of the weekly use is gone, so without one the first call is made alone.
  const [build] = await db
    .select({ weeklyUse: builds.weeklyUse })
    .from(builds)
    .where(eq(builds.id, asker.buildId));
  const unknown = build?.weeklyUse == null && (await getClaudeAccess(db))?.access === 'subscription';
  const first = unknown ? (code.length > 0 ? code : tests).splice(0, 1) : [];
  // Tests start only when all other components are done: started together, they could take the last money first.
  for (const waiting of [first, code, tests]) {
    if (problem !== undefined) break;
    active = Math.min(AT_ONCE, waiting.length);
    await Promise.all(
      Array.from({ length: active }, () =>
        work(waiting).finally(() => {
          active--;
        }),
      ),
    );
  }
  // Asking for the build's state above can fail first when it was stopped; the stop is what counts.
  signal.throwIfAborted();
  if (problem !== undefined) throw problem instanceof Error ? problem : new Error('Explaining failed.');
}

async function explain(
  asker: Asker,
  repositoryId: string,
  componentId: string,
  codeHash: string | null,
): Promise<void> {
  const { db } = asker;
  const input = await readForExplaining(db, repositoryId, componentId);
  if (!input) return;
  await db.update(components).set({ state: 'explaining' }).where(eq(components.id, componentId));
  const shown = pickFiles(input.files);
  const done = await ask(asker, explainRequest(input, shown), explainAnswer, async (tx, answer) => {
    await tx
      .update(components)
      .set({ explanation: answer.explanation, explainedHash: codeHash, state: 'done' })
      .where(eq(components.id, componentId));
    for (const { id, text } of answer.files) {
      const file = shown[id];
      if (file) await tx.update(files).set({ explanation: text }).where(eq(files.id, file.id));
    }
    for (const [id, file] of shown.entries()) {
      const functions = describedIn(file, id, answer.functions.slice(0, MOST_FUNCTIONS));
      if (functions.length > 0) await tx.update(files).set({ functions }).where(eq(files.id, file.id));
    }
  });
  if (!done) {
    // Said openly, and not tried again until the code changes: every try costs money.
    await db
      .update(components)
      .set({
        // Never the text for the older code, which would look like the truth about the new one.
        explanation: NO_EXPLANATION,
        explainedHash: codeHash,
        state: 'done',
      })
      .where(eq(components.id, componentId));
  }
  await saveTexts(db, componentId);
}

export async function readForExplaining(
  db: Db,
  repositoryId: string,
  componentId: string,
): Promise<ExplainInput | null> {
  const [component] = await db
    .select({ name: components.name, system: systems.name })
    .from(components)
    .innerJoin(systems, eq(systems.id, components.systemId))
    .where(eq(components.id, componentId));
  if (!component) return null;
  const own = await db
    .select({ id: files.id, path: files.path, lines: files.lines, content: files.content })
    .from(files)
    .where(eq(files.componentId, componentId))
    .orderBy(files.path);
  const code = own.some((file) => !isTest(file.path)) ? own.filter((file) => !isTest(file.path)) : own;
  if (code.length === 0) return null;
  const ids = code.map((file) => file.id);
  const known = await db
    .select()
    .from(symbols)
    .where(inArray(symbols.fileId, ids))
    .orderBy(asc(symbols.startLine));
  const used = await db
    .select({ id: connections.toFileId, count: sql<number>`sum(${connections.weight})::int` })
    .from(connections)
    .where(and(inArray(connections.toFileId, ids), eq(connections.certainty, 'certain')))
    .groupBy(connections.toFileId);
  const usedBy = new Map(used.map((row) => [row.id, row.count]));
  const { uses, usedBy: users } = await readUses(db, repositoryId, componentId);
  return {
    ...component,
    uses: uses.map((one) => one.name),
    usedBy: users.map((one) => one.name),
    outside: await readOutside(db, componentId),
    callers: await readCallers(db, componentId),
    files: code.map((file) => ({
      ...file,
      usedBy: usedBy.get(file.id) ?? 0,
      symbols: known.filter((symbol) => symbol.fileId === file.id),
    })),
  };
}
