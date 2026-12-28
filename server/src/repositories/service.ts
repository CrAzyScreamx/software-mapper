import type { AvailableRepository, Estimate, Repository, StartBuild } from 'shared/api';
import { DrizzleQueryError, eq } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { DatabaseError } from 'pg';
import type { Db } from '../db/client.ts';
import { builds, repositories } from '../db/schema.ts';
import { installationToken, listRepositories, readLanguages, type GitHubRepository } from '../github/app.ts';
import { GitHubError } from '../github/client.ts';
import { copyRepository } from '../github/copy.ts';
import { enqueue } from '../jobs/queue.ts';
import { estimateBuild, guessCost } from '../maps/estimate.ts';
import { getClaudeAccess } from '../settings/service.ts';

const LANGUAGES = ['TypeScript', 'JavaScript', 'Python'];
const BYTES_PER_LINE = 35;
const AT_ONCE = 10;

export function toRepository(row: typeof repositories.$inferSelect): Repository {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    mappedAt: row.mappedAt?.toISOString() ?? null,
    error: row.error,
    hasAgentToken: row.agentTokenHash !== null,
  };
}

export async function readRepositories(db: Db): Promise<Repository[]> {
  return (await db.select().from(repositories).orderBy(repositories.name)).map(toRepository);
}

/** Lines per repository and push, so opening the list again doesn't ask GitHub about each one again. */
const knownLines = new Map<string, number>();

async function guessLines(token: string, repository: GitHubRepository): Promise<number> {
  const key = `${repository.githubId} ${repository.pushedAt ?? ''}`;
  const known = knownLines.get(key);
  if (known !== undefined) return known;
  const languages = await readLanguages(token, repository.name);
  const bytes = LANGUAGES.reduce((sum, name) => sum + (languages[name] ?? 0), 0);
  const lines = Math.round(bytes / BYTES_PER_LINE);
  knownLines.set(key, lines);
  return lines;
}

/** Repositories the app may read that have no map yet. */
export async function readAvailable(db: Db): Promise<AvailableRepository[]> {
  const mapped = await db.select({ githubId: repositories.githubId }).from(repositories);
  const taken = new Set(mapped.map((one) => one.githubId));
  const open = (await listRepositories(db)).filter((one) => !taken.has(one.githubId));
  const tokens = new Map<number, string>();
  for (const { installationId } of open)
    if (!tokens.has(installationId)) tokens.set(installationId, await installationToken(db, installationId));

  const available: AvailableRepository[] = [];
  let refused: unknown;
  for (let i = 0; i < open.length; i += AT_ONCE) {
    const part = open.slice(i, i + AT_ONCE).map(async (one) => {
      const lines = await guessLines(tokens.get(one.installationId) ?? '', one).catch((error: unknown) => {
        // GitHub can block a single repository. It couldn't be copied either.
        if (!(error instanceof GitHubError) || ![403, 404, 451].includes(error.status)) throw error;
        console.error(`${one.name} is left out of the list:`, error.message);
        refused = error;
        return null;
      });
      if (lines === null) return [];
      return { githubId: one.githubId, name: one.name, lines, cost: guessCost(lines) };
    });
    available.push(...(await Promise.all(part)).flat());
  }
  // All of them refused is something else, such as too many requests. An empty list would hide that.
  if (available.length === 0 && refused instanceof Error) throw refused;
  return available.sort((a, b) => a.name.localeCompare(b.name));
}

async function findAvailable(db: Db, githubId: number): Promise<GitHubRepository> {
  const found = (await listRepositories(db)).find((one) => one.githubId === githubId);
  if (found === undefined)
    throw new HTTPException(404, {
      message: 'The app may not read this repository. Add it on GitHub first.',
    });
  return found;
}

/** A page that asks twice shares one copy. */
const estimating = new Map<number, Promise<Estimate>>();

export async function estimate(db: Db, githubId: number): Promise<Estimate> {
  const running = estimating.get(githubId);
  if (running !== undefined) return running;
  const started = (async () => {
    const found = await findAvailable(db, githubId);
    return copyRepository(db, found, new AbortController().signal, async ({ dir, repository }) => ({
      githubId,
      name: repository.name,
      ...(await estimateBuild(dir)),
    }));
  })().finally(() => estimating.delete(githubId));
  estimating.set(githubId, started);
  return started;
}

export async function startMap(db: Db, { githubId, limit }: StartBuild): Promise<Repository> {
  if ((await getClaudeAccess(db)) === null)
    throw new HTTPException(409, { message: 'Connect Claude on the Settings page first.' });
  const found = await findAvailable(db, githubId);
  const short = (found.name.split('/')[1] ?? '').toLowerCase();
  const [sameName] = await db
    .select({ id: repositories.id })
    .from(repositories)
    .where(eq(repositories.slug, short));
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(repositories)
        .values({
          githubId,
          installationId: found.installationId,
          name: found.name,
          slug: sameName === undefined ? short : `${short}-${githubId}`,
          defaultBranch: found.defaultBranch,
          status: 'building',
          buildLimit: limit,
        })
        .returning();
      if (created === undefined) throw new Error('The repository was not saved.');
      await tx.insert(builds).values({ repositoryId: created.id, kind: 'build', state: 'queued', limit });
      await enqueue(tx, created.id, 'build');
      return toRepository(created);
    });
  } catch (error) {
    if (
      error instanceof DrizzleQueryError &&
      error.cause instanceof DatabaseError &&
      error.cause.code === '23505'
    )
      throw new HTTPException(409, { message: 'This repository already has a map.' });
    throw error;
  }
}

/** Everything about it goes too, and a running build notices within seconds that its job is gone. */
export async function deleteMap(db: Db, id: string): Promise<void> {
  const gone = await db
    .delete(repositories)
    .where(eq(repositories.id, id))
    .returning({ id: repositories.id });
  if (gone.length === 0) throw new HTTPException(404, { message: 'This repository has no map.' });
}
