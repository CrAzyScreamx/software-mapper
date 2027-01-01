import { eq } from 'drizzle-orm';
import { beforeEach, vi } from 'vitest';
import type { fakeClaude } from '../claude/fake.ts';
import type { Db } from '../db/client.ts';
import { testDb } from '../db/testing.ts';
import { builds, repositories, spending } from '../db/schema.ts';
import { saveClaudeAccess, setMonthlyLimit } from '../settings/service.ts';
import { runBuild } from './build.ts';

/** Groups parts by their folder, and explains a component with its name and the number of the call. */
export const GOOD = `
let answer = ({ input, instructions }) => {
  if (!instructions.startsWith('Group')) {
    const ids = [...input.split('\\ncode:')[0].matchAll(/^ {2}(\\d+),/gm)].map((m) => Number(m[1]));
    const name = /component: (.*)/.exec(input)[1];
    return { output: { explanation: 'About ' + name + '.', files: ids.map((id) => ({ id, text: 'File ' + id })), functions: [] }, cost: 0.02 };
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
export const good = `${GOOD} export default answer;`;

export const explained = (input: string): string => /^component: (.*)$/m.exec(input)?.[1] ?? 'grouping';

type Tools = {
  db: Db;
  newRepository: (limit?: number) => Promise<string>;
  run: (
    repositoryId: string,
    dir: string,
    claude: Awaited<ReturnType<typeof fakeClaude>>,
    signal?: AbortSignal,
  ) => Promise<void>;
  buildOf: (id: string) => Promise<typeof builds.$inferSelect | undefined>;
};

/** What the tests of maps share: an empty database before each test, and builds with a fake Claude. */
export async function mapTools(): Promise<Tools> {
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

  const run = (
    repositoryId: string,
    dir: string,
    claude: Awaited<ReturnType<typeof fakeClaude>>,
    signal = new AbortController().signal,
  ) => runBuild({ db, repositoryId, dir, commit: 'abc', signal, claude: claude.command });
  const buildOf = async (id: string) =>
    (await db.select().from(builds).where(eq(builds.repositoryId, id)))[0];
  return { db, newRepository, run, buildOf };
}
