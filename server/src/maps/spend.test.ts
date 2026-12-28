import { eq } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { fakeClaude } from '../claude/fake.ts';
import { builds, spending } from '../db/schema.ts';
import { writeFiles, writeSample } from '../facts/samples/write.ts';
import { deleteMap } from '../repositories/service.ts';
import { chooseClaudeAccess, saveClaudeAccess, setMonthlyLimit } from '../settings/service.ts';
import { groupAnswer } from './group.ts';
import { makeAsker, ask } from './ask.ts';
import { explained, GOOD, good, mapTools } from './testing.ts';
import { reserve, settle, settleLost } from './spend.ts';
import { readBuild, readCodeMap } from './view.ts';

vi.mock('../lookups/embed.ts', () => ({
  embed: (texts: string[]) => Promise.resolve(texts.map(() => new Array<number>(384).fill(0.05))),
}));

const { db, newRepository, run, buildOf } = await mapTools();

test('at the limit the build stops, keeps what is finished, and continues without paying again', async () => {
  const id = await newRepository(0.25);
  const dir = await writeSample('shop');
  const first = await fakeClaude(good);
  await run(id, dir, first);
  const stopped = await buildOf(id);
  expect(stopped).toMatchObject({
    state: 'limit',
    reserved: 0,
    error: expect.stringContaining('limit of $0.25') as string,
  });
  expect(stopped?.spent).toBeLessThanOrEqual(0.25);
  expect(await readBuild(db, id)).toMatchObject({ continueAdds: 0.25, waitingFor: null });
  const done = (await first.calls()).map((call) => explained(call.input));
  expect(done.length).toBeGreaterThan(2);
  expect(
    (await readBuild(db, id)).map.components.filter((component) => component.state === 'done'),
  ).toHaveLength(done.length - 1);

  await db.update(builds).set({ limit: 5, state: 'reading' }).where(eq(builds.repositoryId, id));
  const second = await fakeClaude(good);
  await run(id, dir, second);
  expect((await buildOf(id))?.state).toBe('done');
  const all = [...done, ...(await second.calls()).map((call) => explained(call.input))];
  expect(new Set(all).size).toBe(all.length);
  expect(all).toHaveLength((await readCodeMap(db, id)).components.length + 1);
});

test('the monthly limit and the weekly Claude use hold too', async () => {
  const dir = await writeSample('booking');
  await setMonthlyLimit(db, 0.01);
  const month = await newRepository();
  const unused = await fakeClaude(good);
  await run(month, dir, unused);
  expect(await buildOf(month)).toMatchObject({
    state: 'limit',
    spent: 0,
    error: expect.stringContaining('monthly limit') as string,
  });
  expect((await readBuild(db, month)).continueAdds).toBe(0);
  expect(await unused.calls()).toEqual([]);

  await setMonthlyLimit(db, 50);
  await saveClaudeAccess(db, 'subscription', 'sk-ant-oat01-not-a-real-token');
  const week = await newRepository();
  const claude = await fakeClaude(`${GOOD} export default (call) => ({ ...answer(call), weekly: 0.93 });`);
  await run(week, dir, claude);
  expect(await buildOf(week)).toMatchObject({
    state: 'limit',
    weeklyUse: 0.93,
    error: expect.stringContaining('93%') as string,
  });
  expect(await claude.calls()).toHaveLength(1);
  await chooseClaudeAccess(db, 'apiKey');
});

test('without a reading of the weekly use, one call is made before the others', async () => {
  const dir = await writeSample('shop');
  await saveClaudeAccess(db, 'subscription', 'sk-ant-oat01-not-a-real-token');
  await chooseClaudeAccess(db, 'subscription');
  const id = await newRepository();
  // The groups are made and paid for, then nothing else.
  const stopping = await fakeClaude(
    `${GOOD} export default (call) => call.instructions.startsWith('Group') ? answer(call) : { result: { is_error: true, api_error_status: 529 } };`,
  );
  await expect(run(id, dir, stopping)).rejects.toThrow('Claude could not answer');
  const nearlyGone = await fakeClaude(
    `${GOOD} export default (call) => ({ ...answer(call), weekly: 0.95 });`,
  );
  await run(id, dir, nearlyGone);
  expect((await buildOf(id))?.state).toBe('limit');
  expect(await nearlyGone.calls()).toHaveLength(1);
  // With room left, the others follow.
  const fine = await fakeClaude(`${GOOD} export default (call) => ({ ...answer(call), weekly: 0.2 });`);
  await run(id, dir, fine);
  expect((await buildOf(id))?.state).toBe('done');
  await chooseClaudeAccess(db, 'apiKey');
});

test('no call starts after Stop, also before the run hears of it', async () => {
  const id = await newRepository();
  const claude = await fakeClaude(
    `${GOOD} export default async (call) => { await new Promise((done) => setTimeout(done, 300)); return answer(call); };`,
  );
  const going = run(id, await writeSample('shop'), claude);
  void going.catch(() => undefined);
  await vi.waitFor(
    async () => {
      expect((await claude.calls()).length).toBeGreaterThan(1);
    },
    { timeout: 15_000 },
  );
  await db.update(builds).set({ state: 'stopped' }).where(eq(builds.repositoryId, id));
  const before = (await claude.calls()).length;
  await expect(going).rejects.toThrow('stopped');
  // Those that had their money already may still show up.
  expect((await claude.calls()).length).toBeLessThanOrEqual(Math.max(before, 4));
  expect(await buildOf(id)).toMatchObject({ state: 'stopped', reserved: 0 });
});

test('a call that ends after its map was deleted counts once', async () => {
  const id = await newRepository();
  const build = (await buildOf(id))?.id ?? '';
  await reserve(db, build, 0.4);
  await deleteMap(db, id);
  const month = async () => (await db.select().from(spending))[0]?.spent;
  expect(await month()).toBeCloseTo(0.4);
  await db.transaction((tx) => settle(tx, build, 0.4, 0.1, null));
  expect(await month()).toBeCloseTo(0.1);
  await db.transaction((tx) => settle(tx, build, 0.4, null, null));
  expect(await month()).toBeCloseTo(0.1);
});

test('money held by a crashed run counts as spent', async () => {
  const id = await newRepository(1);
  await db.update(builds).set({ reserved: 0.99 }).where(eq(builds.repositoryId, id));
  await run(id, await writeSample('shop'), await fakeClaude(good));
  expect(await buildOf(id)).toMatchObject({ state: 'limit', spent: 0.99, reserved: 0 });
  expect((await db.select().from(spending))[0]?.spent).toBeCloseTo(0.99);
});

test('money held by a crash is counted at the start of the server, for every repository', async () => {
  const [one, two] = [await newRepository(), await newRepository()];
  await db.update(builds).set({ reserved: 0.5 }).where(eq(builds.repositoryId, one));
  await db.update(builds).set({ reserved: 0.25, state: 'stopped' }).where(eq(builds.repositoryId, two));
  await settleLost(db);
  expect(await buildOf(one)).toMatchObject({ spent: 0.5, reserved: 0 });
  expect(await buildOf(two)).toMatchObject({ spent: 0.25, reserved: 0 });
  expect((await db.select().from(spending))[0]?.spent).toBeCloseTo(0.75);
});

test('a call whose result cannot be saved is still paid for', async () => {
  const id = await newRepository();
  const { command } = await fakeClaude(
    `${GOOD} export default () => ({ output: { systems: [{ name: 'A\\0', explanation: '', components: [] }] }, cost: 0.4 })`,
  );
  const asker = makeAsker(db, (await buildOf(id))?.id ?? '', command, new AbortController().signal);
  const request = { instructions: '', input: '', schema: {}, maxOutput: 100 };
  const names: string[] = [];
  const saving = ask(asker, request, groupAnswer, (_, output) => {
    names.push(output.systems[0]?.name ?? '');
    return Promise.reject(new Error('disk full'));
  });
  await expect(saving).rejects.toThrow('disk full');
  asker.close();
  expect(await buildOf(id)).toMatchObject({ spent: 0.4, reserved: 0 });
  // Postgres can't store a zero character.
  expect(names).toEqual(['A']);
});

test('a refused key ends the build with a clear reason and costs nothing', async () => {
  const id = await newRepository();
  const claude = await fakeClaude(
    `export default () => ({ cost: 0, result: { total_cost_usd: undefined, is_error: true, api_error_status: 401, result: 'Invalid API key' } })`,
  );
  await expect(run(id, await writeSample('shop'), claude)).rejects.toThrow(
    'Claude did not accept the API key',
  );
  expect(await buildOf(id)).toMatchObject({ spent: 0, reserved: 0 });
});

test('calls that start together cannot pass a limit together', async () => {
  const id = await newRepository(1);
  const build = (await buildOf(id))?.id ?? '';
  const reasons = await Promise.all([1, 2, 3, 4].map(() => reserve(db, build, 0.4)));
  expect(reasons.filter((reason) => reason === null)).toHaveLength(2);
  expect((await buildOf(id))?.reserved).toBeCloseTo(0.8);
});

test('a call that ends without a price counts as the highest price', async () => {
  const id = await newRepository();
  const silent = await fakeClaude(`export default () => ({ silent: true })`);
  await expect(run(id, await writeSample('shop'), silent)).rejects.toThrow();
  const build = await buildOf(id);
  expect(build?.reserved).toBe(0);
  expect(build?.spent).toBeGreaterThan(0.1);
});

test('tests are sent in part, and only after the code when money is short', async () => {
  const id = await newRepository(0.25);
  const long = Array.from({ length: 2000 }, (_, i) => `check(${i});`).join('\n');
  // Takes longer to read than the tests, so these would be first if all started together.
  const slow = Array.from({ length: 5000 }, (_, i) => `export function f${i}() {}`).join('\n');
  const dir = await writeFiles({ 'src/a.ts': slow, 'tests/a.ts': long, 'tests/b.ts': long });
  const dear = await fakeClaude(
    `${GOOD} export default (call) => ({ ...answer(call), cost: call.instructions.startsWith('Group') ? 0.03 : 0.12 });`,
  );
  await run(id, dir, dear);
  expect((await buildOf(id))?.state).toBe('limit');
  expect((await dear.calls()).map((call) => explained(call.input))).toEqual(['grouping', 'src']);

  await db.update(builds).set({ limit: 5, state: 'reading' }).where(eq(builds.repositoryId, id));
  const claude = await fakeClaude(good);
  await run(id, dir, claude);
  const [call, ...more] = await claude.calls();
  expect(more).toEqual([]);
  expect(explained(call?.input ?? '')).toBe('tests');
  expect(call?.input.length).toBeLessThan(10_000);
});
