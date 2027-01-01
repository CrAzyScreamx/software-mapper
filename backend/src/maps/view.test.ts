import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Build, CodeMap, ComponentDetail, FilePage } from 'shared/api';
import { and, eq } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { fakeClaude } from '../claude/fake.ts';
import { createApp } from '../app.ts';
import { builds, chunks, components, connections, files, jobs } from '../db/schema.ts';
import { writeFiles, writeSample } from '../facts/samples/write.ts';
import { embed } from '../lookups/embed.ts';
import { runUpdate } from './build.ts';
import { readLinks } from './links.ts';
import { mapRoutes } from './routes.ts';
import { explained, GOOD, good, mapTools } from './testing.ts';
import { keepOwnText, readBuild, readCodeMap, readComponent, saveOwnText, useClaudeText } from './view.ts';

vi.mock('../lookups/embed.ts', () => ({
  embed: vi.fn((texts: string[]) => Promise.resolve(texts.map(() => new Array<number>(384).fill(0.05)))),
}));

const { db, newRepository, run } = await mapTools();

test('an update that waits is said to be queued', async () => {
  const id = await newRepository();
  await db.update(builds).set({ state: 'done', percent: 100 }).where(eq(builds.repositoryId, id));
  await db.insert(jobs).values({ repositoryId: id, kind: 'update' });
  expect(await readBuild(db, id)).toMatchObject({ state: 'queued', percent: 0, waitingFor: null });
  const other = await newRepository();
  await db.insert(jobs).values({ repositoryId: other, kind: 'build', status: 'running' });
  expect((await readBuild(db, id)).waitingFor).toMatch(/^me\/r\d+$/);
  expect((await readBuild(db, other)).waitingFor).toBeNull();
});

test('saving an edit does not wait for the search model', async () => {
  const id = await newRepository();
  await run(id, await writeSample('shop'), await fakeClaude(good));
  const [component] = await db.select().from(components).where(eq(components.repositoryId, id));
  // The first time, the model is downloaded.
  vi.mocked(embed).mockReturnValueOnce(new Promise(() => undefined));
  const saved = mapRoutes(db).request(`/${id}/components/${component?.id}/explanation`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Zebra words.', version: 'x' }),
  });
  const waited = new Promise((resolve) => setTimeout(resolve, 3000, 'still waiting'));
  expect(await Promise.race([saved, waited])).toMatchObject({ status: 200 });
  expect(await db.$count(chunks, eq(chunks.text, 'Zebra words.'))).toBe(1);
});

test('a file that a newer version reads better is no longer counted as misread', async () => {
  const id = await newRepository();
  const dir = await writeSample('shop');
  await run(id, dir, await fakeClaude(good));
  await db.update(files).set({ misread: true }).where(eq(files.path, 'apps/api/src/email/mailer.ts'));
  expect((await readBuild(db, id)).misreadFiles).toBe(1);
  const again = await fakeClaude(good);
  await run(id, dir, again);
  expect((await readBuild(db, id)).misreadFiles).toBe(0);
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
  const seen = (await readComponent(db, id, edited)).explanation.version;
  await saveOwnText(db, id, edited, { text: 'My own words.', version: seen });
  await saveOwnText(db, id, renamed, { text: 'The basket.', version: 'x' });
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
  const { version } = detail.explanation;
  expect(version).not.toBe(seen);
  expect(detail.explanation).toEqual({
    text: 'My own words.',
    writtenBy: 'owner',
    codeChanged: true,
    suggestion: 'Newer.',
    version,
  });
  // Saved from a page that was opened before the update: the owner hasn't seen the newer code.
  expect(await saveOwnText(db, id, edited, { text: 'My own words.', version: seen })).toMatchObject({
    codeChanged: true,
    suggestion: 'Newer.',
  });
  expect(detail.files.map((file) => file.path)).toEqual([
    'apps/api/src/email/mailer.ts',
    'apps/api/src/email/templates.ts',
  ]);
  expect(detail.files[0]?.id).toBe(mail[0]?.id);
  expect((await readComponent(db, id, renamed)).files.map((file) => file.path)).toEqual([
    'apps/web/src/basket/useCart.ts',
  ]);

  expect(await keepOwnText(db, id, edited, { version: seen })).toMatchObject({ codeChanged: true });
  expect(await keepOwnText(db, id, edited, { version })).toEqual({
    text: 'My own words.',
    writtenBy: 'owner',
    codeChanged: false,
    suggestion: null,
    version,
  });
  expect(await useClaudeText(db, id, edited)).toEqual({
    text: 'Newer.',
    writtenBy: 'claude',
    codeChanged: false,
    suggestion: null,
    version,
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
  await saveOwnText(db, id, notify?.id ?? '', { text: 'Texts guests.', version: notify?.codeHash ?? '' });
  await rm(join(dir, 'src/booking/notify'), { recursive: true });
  await run(id, dir, await fakeClaude(good));
  expect(await readComponent(db, id, notify?.id ?? '')).toMatchObject({
    lines: 0,
    files: [],
    explanation: { text: 'Texts guests.', codeChanged: true, suggestion: null },
  });
  // Keeping the text doesn't bring the code back.
  const { version } = (await readComponent(db, id, notify?.id ?? '')).explanation;
  expect(await keepOwnText(db, id, notify?.id ?? '', { version })).toMatchObject({ codeChanged: true });
});

test('the owner routes answer 404 for a component of another repository, and need a sign-in', async () => {
  const [one, two] = [await newRepository(), await newRepository()];
  await run(one, await writeFiles({ 'a.ts': 'export const a = 1;' }), await fakeClaude(good));
  const [component] = await db.select().from(components).where(eq(components.repositoryId, one));
  await expect(readComponent(db, two, component?.id ?? '')).rejects.toMatchObject({ status: 404 });
  await expect(saveOwnText(db, two, component?.id ?? '', { text: 'x', version: '' })).rejects.toMatchObject({
    status: 404,
  });
  expect((await createApp(db).request(`/api/repositories/${one}/map`)).status).toBe(401);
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
  const build = (await send('GET', '/build')).body as Build;
  expect(build).toMatchObject({ state: 'done', percent: 100 });
  // The build page asks every two seconds, and the list of files can be megabytes.
  expect(build.map).not.toHaveProperty('files');
  const { components: all } = (await send('GET', '/map')).body as CodeMap;
  const path = `/components/${all[0]?.id ?? ''}`;
  expect((await send('PUT', `${path}/explanation`, { text: '  ', version: 'x' })).status).toBe(400);
  expect((await send('PUT', `${path}/explanation`, { text: 'Mine.' })).status).toBe(400);
  const { version } = ((await send('GET', path)).body as ComponentDetail).explanation;
  expect((await send('PUT', `${path}/explanation`, { text: 'Mine.', version })).body).toMatchObject({
    text: 'Mine.',
    writtenBy: 'owner',
    codeChanged: false,
  });
  expect(await db.select().from(chunks).where(eq(chunks.text, 'Mine.'))).toHaveLength(1);
  expect((await send('GET', path)).body).toMatchObject({ explanation: { text: 'Mine.' } });
  expect((await send('POST', `${path}/explanation/keep`, { version })).body).toMatchObject({ text: 'Mine.' });
  expect((await send('POST', `${path}/explanation/use-claude`)).body).toMatchObject({ writtenBy: 'claude' });
  expect(await db.select().from(chunks).where(eq(chunks.text, 'Mine.'))).toHaveLength(0);
  expect((await send('GET', '/components/not-an-id')).status).toBe(400);
  expect((await send('GET', `/components/${id}`)).status).toBe(404);
  // Nothing is running, so there is nothing to stop.
  expect((await send('POST', '/build/stop')).status).toBe(409);
});

test('a large component gives its files in pages', async () => {
  const id = await newRepository();
  const names = Array.from({ length: 230 }, (_, i) => `src/part_${String(i).padStart(3, '0')}.ts`);
  const code = (path: string): string => `export const ${path.slice(4, 12)} = 1;`;
  const dir = await writeFiles({
    ...Object.fromEntries(names.map((path) => [path, code(path)])),
    'src/deep/index.ts': 'export const deep = 1;\nexport const more = 2;',
    'index.ts': 'export const top = 1;',
  });
  const claude = await fakeClaude(
    `export default ({ instructions, input }) => instructions.startsWith('Group')
      ? { output: { systems: [{ name: 'S', explanation: '', components: [{ name: 'All', ids: [...input.matchAll(/^ {2}(\\d+),/gm)].map((m) => Number(m[1])) }] }] } }
      : { output: { explanation: 'All of it.', files: [] } };`,
  );
  await run(id, dir, claude);
  const map = await readCodeMap(db, id);
  const path = `/${id}/components/${map.components[0]?.id ?? ''}`;
  const get = async (query: string): Promise<FilePage> =>
    (await (await mapRoutes(db).request(`${path}/files${query}`)).json()) as FilePage;
  const detail = await readComponent(db, id, map.components[0]?.id ?? '');
  expect(detail.fileCount).toBe(232);
  const order = map.files.map((file) => file.path);
  expect(detail.files.map((file) => file.path)).toEqual(order.slice(0, 20));

  const pages: FilePage[] = [await get('')];
  for (let next = pages[0]?.next; next; next = pages.at(-1)?.next) pages.push(await get(`?after=${next}`));
  expect(pages.map((page) => page.files.length)).toEqual([100, 100, 32]);
  expect(pages.flatMap((page) => page.files.map((file) => file.path))).toEqual(order);
  expect(pages[0]?.files[0]).toEqual(detail.files[0]);

  expect((await get('?q=PART_01')).files).toHaveLength(10);
  // An underscore is a letter here, not a sign for any letter.
  expect((await get('?q=partx')).files).toEqual([]);
  expect((await get('?q=index.ts')).files.map((file) => file.path)).toEqual([
    'index.ts',
    'src/deep/index.ts',
  ]);
  expect((await mapRoutes(db).request(`${path}/files?after=x`)).status).toBe(400);
  expect((await mapRoutes(db).request(`/${id}/components/${id}/files`)).status).toBe(404);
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
