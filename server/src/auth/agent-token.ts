import { and, eq } from 'drizzle-orm';
import { defineMiddleware } from 'hono/handler';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { hashToken, newToken } from '../db/encryption.ts';
import { repositories } from '../db/schema.ts';

export type AgentEnv = { Variables: { repositoryId: string } };

/** Replaces the repository's token. Only its hash is kept, so this is the one time it can be read. */
export async function createAgentToken(
  db: Db,
  repositoryId: string,
): Promise<{ token: string; slug: string } | undefined> {
  const token = `smt_${newToken()}`;
  const [repository] = await db
    .update(repositories)
    .set({ agentTokenHash: hashToken(token) })
    .where(eq(repositories.id, repositoryId))
    .returning({ slug: repositories.slug });
  return repository === undefined ? undefined : { token, slug: repository.slug };
}

/** For `/mcp/:repository`: the token must belong to the repository in the address. */
export const requireAgent = (db: Db) =>
  defineMiddleware<AgentEnv, '/:repository'>(async (c, next) => {
    const token = /^Bearer (\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
    const [repository] =
      token === undefined
        ? []
        : await db
            .select({ id: repositories.id })
            .from(repositories)
            .where(
              and(
                eq(repositories.slug, c.req.param('repository')),
                eq(repositories.agentTokenHash, hashToken(token)),
              ),
            );
    // The same answer for a wrong token and an unknown repository.
    if (repository === undefined)
      throw new HTTPException(401, {
        res: c.json({ error: 'This token does not open this repository.' }, 401, {
          'WWW-Authenticate': 'Bearer',
        }),
      });
    c.set('repositoryId', repository.id);
    await next();
  });
