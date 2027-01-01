import type { AvailableRepository, Repository, StartBuild } from 'shared/api';
import { DrizzleQueryError, eq, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { DatabaseError } from 'pg';
import type { Db } from '../db/client.ts';
import { builds, components, repositories } from '../db/schema.ts';
import { installationToken, listRepositories, readLanguages, type GitHubRepository } from '../github/app.ts';
import { GitHubError } from '../github/client.ts';
import { enqueue, lockRepository } from '../jobs/queue.ts';
import { guessCost } from '../maps/estimate.ts';
import { addSpending, getClaudeAccess } from '../settings/service.ts';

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
  const rows = await db
    .select({
      repository: repositories,
      size: {
        lines: sql<number>`coalesce(sum(${components.lines}), 0)::int`,
        parts: sql<number>`count(${components.id})::int`,
        partsDone: sql<number>`(count(*) filter (where ${components.state} = 'done'))::int`,
      },
    })
    .from(repositories)
    .leftJoin(components, eq(components.repositoryId, repositories.id))
    .groupBy(repositories.id)
    .orderBy(repositories.name);
  return rows.map(({ repository, size }) => ({ ...toRepository(repository), size }));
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

export async function findAvailable(db: Db, githubId: number): Promise<GitHubRepository> {
  const found = (await listRepositories(db)).find((one) => one.githubId === githubId);
  if (found === undefined)
    throw new HTTPException(404, {
      message: 'The app may not read this repository. Add it on GitHub first.',
    });
  return found;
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
  await db.transaction(async (tx) => {
    if ((await lockRepository(tx, id)) === undefined)
      throw new HTTPException(404, { message: 'This repository has no map.' });
    const gone = await tx
      .delete(builds)
      .where(eq(builds.repositoryId, id))
      .returning({ reserved: builds.reserved });
    await tx.delete(repositories).where(eq(repositories.id, id));
    // Held for calls under way. When they end, settle() in maps/spend.ts corrects this to the real price.
    const held = gone.reduce((sum, build) => sum + build.reserved, 0);
    if (held > 0) await addSpending(tx, held);
  });
}
