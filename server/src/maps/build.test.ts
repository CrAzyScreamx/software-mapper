import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { CodeMap } from 'shared/api';
import { and, eq } from 'drizzle-orm';
import { beforeEach, expect, test, vi } from 'vitest';
import { fakeClaude } from '../claude/fake.ts';
import { createApp } from '../app.ts';
import { testDb } from '../db/testing.ts';
import { builds, chunks, components, connections, files, repositories, spending } from '../db/schema.ts';
import { writeFiles, writeSample } from '../facts/samples/write.ts';
import { chooseClaudeAccess, saveClaudeAccess, setMonthlyLimit } from '../settings/service.ts';
import { runBuild, runUpdate } from './build.ts';
import { readLinks } from './links.ts';
import { mapRoutes } from './routes.ts';
import { reserve } from './spend.ts';
import { keepOwnText, readBuild, readCodeMap, readComponent, saveOwnText, useClaudeText } from './view.ts';

vi.mock('../lookups/embed.ts', () => ({
  embed: (texts: string[]) => Promise.resolve(texts.map(() => new Array<number>(384).fill(0.05))),
}));

// Many small programs are started here, which is slow on a busy computer.
vi.setConfig({ testTimeout: 60_000 });

const db = await testDb();
let nextId = 1;

beforeEach(async () => {
  await db.delete(repositories);
  await db.delete(spending);
  await setMonthlyLimit(db, 50);
  await saveClaudeAccess(db, 'apiKey', 'sk-ant-api03-not-a-real-key');
});

async function newRepository(limit = 5): Promise<string> {
  const number = nextId++;
  const [row] = await db
    .insert(repositories)
    .values({
      githubId: number,
      installationId: 1,
      name: `me/r${number}`,
      slug: `r${number}`,
      defaultBranch: 'main',
      status: 'building',
      buildLimit: limit,
    })
    .returning();
  if (!row) throw new Error('not saved');
  await db.insert(builds).values({ repositoryId: row.id, kind: 'build', limit });
  return row.id;
}

/** Groups parts by their folder, and explains a component with its name and the number of the call. */
const GOOD = `
let answer = ({ input, instructions }) => {
  if (!instructions.startsWith('Group')) {
    const ids = [...input.split('\\ncode:')[0].matchAll(/^ {2}(\\d+),/gm)].map((m) => Number(m[1]));
    const name = /component: (.*)/.exec(input)[1];
    return { output: { explanation: 'About ' + name + '.', files: ids.map((id) => ({ id, text: 'File ' + id })) }, cost: 0.02 };
  }
  const folders = new Map();
  for (const [, id, path] of input.matchAll(/^ {2}(\\d+),([^,]+),/gm)) {
    const folder = path.split('/').slice(0, -1).join(' ') || 'top';
    folders.set(folder, [...(folders.get(folder) ?? []), Number(id)]);
  }
  const all = [...folders].map(([name, ids]) => ({ name, ids }));
  const systems = [];
  for (let i = 0; i < all.length; i += 8) systems.push({ name: 'System ' + (i / 8 + 1), explanation: 'Holds code.', components: all.slice(i, i + 8) });
  return { output: { systems }, cost: 0.03 };
};`;
const good = `${GOOD} export default answer;`;

const run = (
  repositoryId: string,
  dir: string,
  claude: Awaited<ReturnType<typeof fakeClaude>>,
  signal = new AbortController().signal,
) => runBuild({ db, repositoryId, dir, commit: 'abc', signal, claude: claude.command });
const buildOf = async (id: string) => (await db.select().from(builds).where(eq(builds.repositoryId, id)))[0];
const explained = (input: string): string => /^component: (.*)$/m.exec(input)?.[1] ?? 'grouping';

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
    suggestion: null,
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
  // A test file uses the database, which says nothing about the server.
  expect(
    map.links.some((link) => link.from === idOf('apps api src') && link.to === idOf('apps api src db')),
  ).toBe(false);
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

test('money held by a crashed run counts as spent', async () => {
  const id = await newRepository(1);
  await db.update(builds).set({ reserved: 0.99 }).where(eq(builds.repositoryId, id));
  await run(id, await writeSample('shop'), await fakeClaude(good));
  expect(await buildOf(id)).toMatchObject({ state: 'limit', spent: 0.99, reserved: 0 });
  expect((await db.select().from(spending))[0]?.spent).toBeCloseTo(0.99);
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

test('answers that make no sense are never used', async () => {
  const id = await newRepository();
  const dir = await writeSample('booking');
  const missing = await fakeClaude(
    `export default () => ({ output: { systems: [{ name: 'A', explanation: '', components: [{ name: 'B', ids: [0, 0, 99] }] }] } })`,
  );
  await expect(run(id, dir, missing)).rejects.toThrow('no usable grouping');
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
});

test('an update explains only what changed, and an edit is kept and flagged', async () => {
  const id = await newRepository();
  const dir = await writeSample('shop');
  await run(id, dir, await fakeClaude(good));
  const names = async () =>
    new Map(
      (await db.select().from(components).where(eq(components.repositoryId, id))).map((row) => [
        row.name,
        row,
      ]),
    );
  const edited = (await names()).get('apps api src email')?.id ?? '';
  const renamed = (await names()).get('apps web src cart')?.id ?? '';
  await saveOwnText(db, id, edited, 'My own words.');
  await saveOwnText(db, id, renamed, 'The basket.');
  const mail = await db
    .select()
    .from(files)
    .where(and(eq(files.repositoryId, id), eq(files.path, 'apps/api/src/email/mailer.ts')));

  await db
    .insert(builds)
    .values({ repositoryId: id, kind: 'update', limit: 5, createdAt: new Date(Date.now() + 1000) });
  await writeFiles(
    {
      'apps/api/src/email/mailer.ts': 'export async function sendReceipt() { return 2; }',
      'apps/api/src/email/templates.ts': 'export const receipt = 1;',
      'apps/api/src/server.test.ts': 'changed();',
      'apps/web/src/basket/useCart.ts': 'export function useCart() { return 3; }',
    },
    dir,
  );
  await rm(join(dir, 'apps/web/src/cart'), { recursive: true });
  await rm(join(dir, 'apps/web/src/checkout'), { recursive: true });
  const claude = await fakeClaude(
    `${GOOD} export default (call) => { const a = answer(call); a.output.explanation = 'Newer.'; return a; };`,
  );
  await runUpdate({
    db,
    repositoryId: id,
    dir,
    commit: 'def',
    signal: new AbortController().signal,
    claude: claude.command,
  });

  expect((await claude.calls()).map((call) => explained(call.input)).sort()).toEqual([
    'apps api src email',
    'apps web src cart',
  ]);
  const after = await names();
  expect(after.has('apps web src checkout')).toBe(false);
  expect(after.get('apps api src email')).toMatchObject({ id: edited, state: 'done' });
  const detail = await readComponent(db, id, edited);
  expect(detail.explanation).toEqual({ text: 'My own words.', writtenBy: 'owner', suggestion: 'Newer.' });
  expect(detail.files.map((file) => file.path)).toEqual([
    'apps/api/src/email/mailer.ts',
    'apps/api/src/email/templates.ts',
  ]);
  expect(detail.files[0]?.id).toBe(mail[0]?.id);
  expect((await readComponent(db, id, renamed)).files.map((file) => file.path)).toEqual([
    'apps/web/src/basket/useCart.ts',
  ]);

  expect(await keepOwnText(db, id, edited)).toEqual({
    text: 'My own words.',
    writtenBy: 'owner',
    suggestion: null,
  });
  expect(await useClaudeText(db, id, edited)).toEqual({
    text: 'Newer.',
    writtenBy: 'claude',
    suggestion: null,
  });
});

test("the owner's words stay when all code under them is gone", async () => {
  const id = await newRepository();
  const dir = await writeSample('booking');
  await run(id, dir, await fakeClaude(good));
  const [notify] = await db
    .select()
    .from(components)
    .where(and(eq(components.repositoryId, id), eq(components.name, 'src booking notify')));
  await saveOwnText(db, id, notify?.id ?? '', 'Texts guests.');
  await rm(join(dir, 'src/booking/notify'), { recursive: true });
  await run(id, dir, await fakeClaude(good));
  expect(await readComponent(db, id, notify?.id ?? '')).toMatchObject({
    lines: 0,
    files: [],
    explanation: { text: 'Texts guests.' },
  });
});

test('the owner routes answer 404 for a component of another repository, and need a sign-in', async () => {
  const [one, two] = [await newRepository(), await newRepository()];
  await run(one, await writeFiles({ 'a.ts': 'export const a = 1;' }), await fakeClaude(good));
  const [component] = await db.select().from(components).where(eq(components.repositoryId, one));
  await expect(readComponent(db, two, component?.id ?? '')).rejects.toMatchObject({ status: 404 });
  await expect(saveOwnText(db, two, component?.id ?? '', 'x')).rejects.toMatchObject({ status: 404 });
  expect((await createApp(db).request(`/api/repositories/${one}/map`)).status).toBe(401);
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

test('a connection that is only likely is not drawn', async () => {
  const id = await newRepository();
  await run(id, await writeSample('shop'), await fakeClaude(good));
  const before = await readLinks(db, id);
  await db.update(connections).set({ certainty: 'likely' }).where(eq(connections.repositoryId, id));
  expect(before.length).toBeGreaterThan(5);
  expect(await readLinks(db, id)).toEqual([]);
});

test('the pages read and edit the map over HTTP', async () => {
  const id = await newRepository();
  await run(id, await writeSample('booking'), await fakeClaude(good));
  const send = async (method: string, path: string, body?: object) => {
    const response = await mapRoutes(db).request(`/${id}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: response.ok ? ((await response.json()) as unknown) : null };
  };
  expect((await send('GET', '/build')).body).toMatchObject({ state: 'done', percent: 100 });
  const { components: all } = (await send('GET', '/map')).body as CodeMap;
  const path = `/components/${all[0]?.id ?? ''}`;
  expect((await send('PUT', `${path}/explanation`, { text: '  ' })).status).toBe(400);
  expect((await send('PUT', `${path}/explanation`, { text: 'Mine.' })).body).toMatchObject({
    text: 'Mine.',
    writtenBy: 'owner',
  });
  expect(await db.select().from(chunks).where(eq(chunks.text, 'Mine.'))).toHaveLength(1);
  expect((await send('GET', path)).body).toMatchObject({ explanation: { text: 'Mine.' } });
  expect((await send('POST', `${path}/explanation/keep`)).body).toMatchObject({ text: 'Mine.' });
  expect((await send('POST', `${path}/explanation/use-claude`)).body).toMatchObject({ writtenBy: 'claude' });
  expect(await db.select().from(chunks).where(eq(chunks.text, 'Mine.'))).toHaveLength(0);
  expect((await send('GET', '/components/not-an-id')).status).toBe(400);
  expect((await send('GET', `/components/${id}`)).status).toBe(404);
  // Nothing is running, so there is nothing to stop.
  expect((await send('POST', '/build/stop')).status).toBe(409);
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

test('the main file of a component comes first and its tests last', async () => {
  const id = await newRepository();
  const long = Array.from({ length: 50 }, (_, i) => `export const v${i} = ${i};`).join('\n');
  const dir = await writeFiles({
    // Used most, but only by its own component and by tests.
    'pay/a-helper.ts': 'export function help() {}',
    'pay/b-long.ts': `import { help } from './a-helper';\nexport function b() { help(); help(); help(); }\n${long}`,
    'pay/c-main.ts': `import { help } from './a-helper';\nexport function pay() { help(); }`,
    'pay/a.test.ts': `import { help } from './a-helper';\nhelp(); help(); help();\n${long}\n${long}`,
    'web/page.ts': `import { pay } from '../pay/c-main';\npay();`,
    'web/start.ts': `import './page';\n${long}`,
  });
  await run(id, dir, await fakeClaude(good));
  const map = await readCodeMap(db, id);
  const pay = map.components.find((component) => component.name === 'pay')?.id ?? '';
  const order = ['pay/c-main.ts', 'pay/b-long.ts', 'pay/a-helper.ts', 'pay/a.test.ts'];
  expect((await readComponent(db, id, pay)).files.map((file) => file.path)).toEqual(order);
  expect(map.files.filter((file) => file.componentId === pay).map((file) => file.path)).toEqual(order);
  // Nothing outside uses these, so the longest is first.
  const web = map.files.filter((file) => file.componentId !== pay).map((file) => file.path);
  expect(web).toEqual(['web/start.ts', 'web/page.ts']);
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
