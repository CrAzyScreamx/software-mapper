import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { fakeClaude } from '../claude/fake.ts';
import { builds, chunks, components, connections, files, spending, symbols } from '../db/schema.ts';
import { writeFiles, writeSample } from '../facts/samples/write.ts';
import { NoRetry } from '../jobs/queue.ts';
import { embed, embedQuestion } from '../lookups/embed.ts';
import { answerQuestion } from '../lookups/lookup.ts';
import { readCallers } from './links.ts';
import { explained, GOOD, good, mapTools } from './testing.ts';
import { readBuild, readCodeMap, readComponent, useClaudeText } from './view.ts';

vi.mock('../lookups/embed.ts', () => ({
  embed: vi.fn((texts: string[]) => Promise.resolve(texts.map(() => new Array<number>(384).fill(0.05)))),
  embedQuestion: vi.fn(() => Promise.reject(new Error('The model is not there.'))),
}));

const { db, newRepository, run, buildOf } = await mapTools();

test('a build ends with a whole map, whose connections come from the parser', async () => {
  const id = await newRepository();
  const claude = await fakeClaude(good);
  await run(id, await writeSample('shop'), claude);
  const map = await readCodeMap(db, id);
  const calls = await claude.calls();
  expect(await buildOf(id)).toMatchObject({ state: 'done', percent: 100, reserved: 0, commit: 'abc' });
  expect((await buildOf(id))?.spent).toBeCloseTo(0.03 + 0.02 * map.components.length);
  expect((await db.select().from(spending))[0]?.spent).toBeCloseTo((await buildOf(id))?.spent ?? 0);
  expect(calls).toHaveLength(map.components.length + 1);
  expect(map.files).toHaveLength(20);
  expect(map.components.every((component) => component.state === 'done')).toBe(true);
  const idOf = (name: string) => map.components.find((component) => component.name === name)?.id ?? '';
  const routes = await readComponent(db, id, idOf('apps api src routes'));
  expect(routes.explanation).toEqual({
    text: 'About apps api src routes.',
    writtenBy: 'claude',
    codeChanged: false,
    suggestion: null,
    version: expect.stringMatching(/^\w{64}$/) as string,
  });
  expect(routes.uses.map((use) => use.name).sort()).toEqual([
    'apps api src auth',
    'apps api src db',
    'apps api src email',
    'packages billing src',
  ]);
  expect(routes.usedBy.map((use) => use.name)).toEqual(['apps api src']);
  expect(routes.outside).toEqual(['express']);
  expect(routes.files[0]?.snippet).toMatchObject({
    startLine: 6,
    code: expect.stringContaining('export function orderRoutes') as string,
  });
  // What other components call, so the explanation can say what it is for. Not from tests, nor from inside.
  const callers = await readCallers(db, idOf('packages billing src'));
  expect(callers).toContainEqual(
    expect.stringMatching(/^createInvoice in routes\/orders\.ts .*: .*createInvoice\(/),
  );
  expect(callers.some((line) => line.includes('.test.'))).toBe(false);
  expect(calls.some((call) => JSON.stringify(call).includes(callers[0] ?? '-'))).toBe(true);
  // A test file uses the database, which says nothing about the server.
  expect(
    map.links.some((link) => link.from === idOf('apps api src') && link.to === idOf('apps api src db')),
  ).toBe(false);
});

test('everything is explained and found by its words before the slow part of the search starts', async () => {
  const id = await newRepository();
  const dir = await writeSample('shop');
  const seen: { state?: string; done: boolean; pieces: number; minutesLeft?: number | null }[] = [];
  vi.mocked(embed).mockImplementation(async (texts) => {
    const build = await buildOf(id);
    const parts = await db.select().from(components).where(eq(components.repositoryId, id));
    seen.push({
      state: build?.state,
      done: parts.every((part) => part.state === 'done' && part.explanation !== ''),
      pieces: await db.$count(chunks, eq(chunks.repositoryId, id)),
      minutesLeft: build?.minutesLeft,
    });
    // The model may still be downloading, so a question must not wait for it.
    if (seen.length === 1) {
      expect((await answerQuestion(db, id, 'createInvoice')).answer?.name).toBe('packages billing');
      expect(embedQuestion).not.toHaveBeenCalled();
    }
    if (seen.length === 2) throw new Error('The model broke.');
    return texts.map(() => new Array<number>(384).fill(0.05));
  });
  await writeFiles(
    Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`many/f${i}.ts`, `export const v${i} = ${i};`])),
    dir,
  );
  await expect(run(id, dir, await fakeClaude(good))).rejects.toThrow('The model broke.');
  expect(seen).toMatchObject([
    { state: 'indexing', done: true, minutesLeft: null },
    { state: 'indexing', done: true, minutesLeft: 1 },
  ]);
  expect(seen[0]?.pieces).toBeGreaterThan(90);
  // With a part of the search ready and a broken model, words still find the answer.
  vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
  const { answer } = await answerQuestion(db, id, 'Which countries have a VAT rate?');
  expect(answer?.name).toBe('packages billing');
  // The next run pays nothing and reads only the rest.
  const again = await fakeClaude(good);
  await run(id, dir, again);
  expect(await again.calls()).toEqual([]);
  expect(await buildOf(id)).toMatchObject({ state: 'done', minutesLeft: null });
  expect(await db.$count(chunks, isNull(chunks.embedding))).toBe(0);
});

test('no secret reaches Claude or the database', async () => {
  const secret = ['gh', 'p_q8Zr2LmX0vTn5KcW7yBd3HsJ9fGa4PeU12'].join('');
  const id = await newRepository();
  const dir = await writeFiles({
    'a/one.ts': `// ${secret}\nexport const password = 'hunter2-hunter2';\nexport function one() {}`,
    'b/two.ts': `import { one } from '../a/one';\none();`,
    '.env': `KEY=${secret}`,
    'package.json': `{"name": "x", "token": "${secret}"}`,
  });
  const claude = await fakeClaude(good);
  await run(id, dir, claude);
  const everything = JSON.stringify([
    await claude.calls(),
    await db.select().from(files),
    await db.select().from(chunks),
    await db.select().from(components),
    await db.select().from(connections),
  ]);
  expect(everything).toContain('one.ts');
  expect(everything).not.toContain(secret);
  expect(everything).not.toContain('hunter2');
});

test('stopping keeps the answers under way, and the next run pays only for the rest', async () => {
  const id = await newRepository();
  const dir = await writeSample('shop');
  const slow = await fakeClaude(
    `${GOOD} export default async (call) => { await new Promise((done) => setTimeout(done, 700)); return answer(call); };`,
  );
  const stop = new AbortController();
  const stopped = run(id, dir, slow, stop.signal);
  void stopped.catch(() => undefined);
  await vi.waitFor(
    async () => {
      expect((await slow.calls()).length).toBeGreaterThan(1);
    },
    { timeout: 15_000 },
  );
  stop.abort();
  await db.update(builds).set({ state: 'stopped' }).where(eq(builds.repositoryId, id));
  // Continued at once, while the stopped run is still saving.
  await db.update(builds).set({ state: 'reading' }).where(eq(builds.repositoryId, id));
  const second = await fakeClaude(good);
  await Promise.all([expect(stopped).rejects.toThrow(), run(id, dir, second)]);
  const before = (await slow.calls()).map((call) => explained(call.input));
  const after = (await second.calls()).map((call) => explained(call.input));
  expect(before.length).toBeLessThan(6);
  expect([...before, ...after].filter((name) => before.includes(name) && after.includes(name))).toEqual([]);
  expect(await buildOf(id)).toMatchObject({ state: 'done', reserved: 0 });
  expect((await buildOf(id))?.spent).toBeCloseTo(0.03 + 0.02 * (before.length + after.length - 1));
});

test('a Claude Code that would read files named with @ is refused before anything is sent', async () => {
  const id = await newRepository();
  const claude = await fakeClaude(good);
  claude.command.env = { ...claude.command.env, FAKE_VERSION: '2.1.298 (Claude Code)' };
  await expect(run(id, await writeSample('shop'), claude)).rejects.toThrow('too old to be safe');
  expect(await claude.calls()).toEqual([]);
});

test('files read only in part are counted, and very long names are cut', async () => {
  const id = await newRepository();
  // Random, because Postgres makes a repeated letter small enough to store.
  const long = `n${randomBytes(2000).toString('hex')}`;
  const dir = await writeFiles({
    'broken.py': 'def ok():\n    pass\n\ndef (((:\n',
    'long.ts': `export function ${long}() {}`,
    'types.d.ts': 'export type A = 1;',
    'made.ts': '// @generated\nexport const a = 1;',
  });
  await run(id, dir, await fakeClaude(good));
  expect(await readBuild(db, id)).toMatchObject({ state: 'done', misreadFiles: 1, leftOutFiles: 2 });
  const names = (await db.select().from(symbols).where(eq(symbols.repositoryId, id))).map((row) => row.name);
  expect(names.sort()).toEqual([long.slice(0, 200), 'ok']);
});

test('answers that make no sense are never used', async () => {
  const id = await newRepository();
  const dir = await writeSample('booking');
  const missing = await fakeClaude(
    `export default () => ({ output: { systems: [{ name: 'A', explanation: '', components: [{ name: 'B', ids: [0, 0, 99] }] }] } })`,
  );
  // Tried again by the worker, it would be paid for three times over.
  const failed = run(id, dir, missing);
  await expect(failed).rejects.toThrow('no usable grouping');
  await expect(failed).rejects.toBeInstanceOf(NoRetry);
  expect(await missing.calls()).toHaveLength(2);

  const empty = await fakeClaude(
    `${GOOD} export default (call) => call.instructions.startsWith('Group') ? answer(call) : { output: { explanation: '', files: [] } };`,
  );
  await run(id, dir, empty);
  const [component] = await db.select().from(components).where(eq(components.repositoryId, id));
  expect(component?.explanation).toMatch(/^Claude gave no usable explanation/);
  const again = await fakeClaude(good);
  await run(id, dir, again);
  expect(await again.calls()).toEqual([]);

  // A text about older code must not stay as if it were about the new code.
  const [sms] = await db
    .select()
    .from(components)
    .where(and(eq(components.repositoryId, id), eq(components.name, 'src booking notify')));
  await db
    .update(components)
    .set({ explanation: 'Sends pigeons.', ownerText: 'Mine.', ownerSawHash: sms?.codeHash })
    .where(eq(components.id, sms?.id ?? ''));
  await db.update(files).set({ explanation: 'Birds.' }).where(eq(files.repositoryId, id));
  await writeFiles({ 'src/booking/notify/sms.py': 'def send_text():\n    pass\n' }, dir);
  await run(id, dir, empty);
  const now = await readComponent(db, id, sms?.id ?? '');
  expect(now.explanation).toMatchObject({ text: 'Mine.', codeChanged: true, suggestion: null });
  expect((await useClaudeText(db, id, sms?.id ?? '')).text).toMatch(/^Claude gave no usable explanation/);
  // What was said about the changed file is gone too.
  const [file] = await db
    .select()
    .from(files)
    .where(and(eq(files.repositoryId, id), eq(files.path, 'src/booking/notify/sms.py')));
  expect(file?.explanation).toBe('');
});

test('a new file with a common name does not take the place of a deleted one', async () => {
  const id = await newRepository();
  const dir = await writeFiles({
    'pay/index.ts': 'export const pay = 1;',
    'web/page.ts': 'export const page = 1;',
  });
  await run(id, dir, await fakeClaude(good));
  const pay = (await readCodeMap(db, id)).components.find((component) => component.name === 'pay')?.id;
  await rm(join(dir, 'pay'), { recursive: true });
  await writeFiles({ 'web/icons/index.ts': 'export const icon = 2;' }, dir);
  await run(id, dir, await fakeClaude(good));
  const map = await readCodeMap(db, id);
  expect(map.components.map((component) => component.name)).toEqual(['web']);
  expect(map.components[0]?.id).not.toBe(pay);
  expect(map.files.map((file) => file.path).sort()).toEqual(['web/icons/index.ts', 'web/page.ts']);
});

test('continuing never moves the percent back', async () => {
  const id = await newRepository();
  await db.update(builds).set({ percent: 60 }).where(eq(builds.repositoryId, id));
  const refused = await fakeClaude(
    `export default () => ({ result: { total_cost_usd: undefined, is_error: true, api_error_status: 401 } })`,
  );
  await expect(run(id, await writeSample('shop'), refused)).rejects.toThrow('did not accept');
  expect((await buildOf(id))?.percent).toBe(60);
  await run(id, await writeSample('shop'), await fakeClaude(good));
  expect((await buildOf(id))?.percent).toBe(100);
});

test('what is said about functions stays until their file changes, and invented names are dropped', async () => {
  const id = await newRepository();
  const dir = await writeFiles({
    'pay/card.ts': 'export function charge() {}\nexport class Till {\n  open() {}\n}\n',
    'pay/cash.ts': 'export function count() {}\n',
  });
  const says = (functions: string) =>
    fakeClaude(
      `${GOOD} export default (call) => { const said = answer(call); if (said.output.functions) said.output.functions = ${functions}; return said; };`,
    );
  await run(
    id,
    dir,
    await says(
      `['charge', 'open', 'refund', 'count'].flatMap((name) => [0, 1].map((file) => ({ file, name, text: 'About ' + name })))`,
    ),
  );
  const functionsOf = async (path: string) =>
    (
      await db
        .select()
        .from(files)
        .where(and(eq(files.repositoryId, id), eq(files.path, path)))
    )[0]?.functions;
  expect(await functionsOf('pay/card.ts')).toEqual([
    { name: 'charge', startLine: 1, endLine: 1, text: 'About charge' },
    { name: 'Till.open', startLine: 3, endLine: 3, text: 'About open' },
  ]);
  await writeFiles({ 'pay/cash.ts': 'export function count() { return 1; }\n' }, dir);
  // A mistake in this extra must not cost the explanation.
  await run(id, dir, await says(`'nothing'`));
  expect(await functionsOf('pay/card.ts')).toHaveLength(2);
  expect(await functionsOf('pay/cash.ts')).toEqual([]);
  expect((await readCodeMap(db, id)).components.every((component) => component.state === 'done')).toBe(true);
  expect(
    await db.$count(
      chunks,
      and(eq(chunks.repositoryId, id), isNotNull(chunks.componentId), isNotNull(chunks.startLine)),
    ),
  ).toBe(2);
});
