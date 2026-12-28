import type { AgentCommand } from 'shared/api';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createAgentToken } from '../auth/agent-token.ts';
import { LEAST_LIMIT } from '../claude/price.ts';
import type { Db } from '../db/client.ts';
import { env } from '../env.ts';
import { validate } from '../validate.ts';
import { readEstimate } from './estimate.ts';
import { deleteMap, readAvailable, readRepositories, startMap } from './service.ts';

const githubId = z.coerce.number().int().positive();
const LIMIT = `The limit must be at least $${LEAST_LIMIT.toFixed(2)} and at most $100,000.`;
const id = validate('param', z.object({ id: z.uuid() }));

export const repositoryRoutes = (db: Db) =>
  new Hono()
    .get('/', async (c) => c.json(await readRepositories(db)))
    .get('/available', async (c) => c.json(await readAvailable(db)))
    .get('/available/:githubId/estimate', validate('param', z.object({ githubId })), async (c) =>
      c.json(await readEstimate(db, c.req.valid('param').githubId)),
    )
    .post(
      '/',
      validate(
        'json',
        z.object({
          githubId: z.number().int().positive(),
          limit: z.number(LIMIT).min(LEAST_LIMIT, LIMIT).max(100_000, LIMIT),
        }),
      ),
      async (c) => c.json(await startMap(db, c.req.valid('json')), 201),
    )
    .delete('/:id', id, async (c) => {
      await deleteMap(db, c.req.valid('param').id);
      return c.body(null, 204);
    })
    .post('/:id/token', id, async (c) => {
      const created = await createAgentToken(db, c.req.valid('param').id);
      if (created === undefined) throw new HTTPException(404, { message: 'This repository has no map.' });
      // Claude Code refuses to add a name it already has. The semicolon works in PowerShell and in Unix shells.
      const removeOld = created.replaced ? 'claude mcp remove software-mapper; ' : '';
      const answer: AgentCommand = {
        command: `${removeOld}claude mcp add --transport http software-mapper ${env.PUBLIC_URL}/mcp/${created.slug} --header "Authorization: Bearer ${created.token}"`,
      };
      return c.json(answer);
    });
