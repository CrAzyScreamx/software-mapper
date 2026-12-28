import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { continueBuild, stopBuild } from '../jobs/queue.ts';
import { embedMissing, saveTexts } from '../lookups/index.ts';
import { validate } from '../validate.ts';
import {
  keepOwnText,
  readBuild,
  readCodeMap,
  readComponent,
  readFiles,
  saveOwnText,
  useClaudeText,
} from './view.ts';

const one = validate('param', z.object({ id: z.uuid() }));
const component = validate('param', z.object({ id: z.uuid(), componentId: z.uuid() }));
const filePage = validate(
  'query',
  z.object({
    q: z.string().max(1000).default(''),
    after: z.coerce.number().int().min(0).max(1e9).default(0),
  }),
);
const version = z.string().max(100);
const ownText = validate(
  'json',
  z.object({
    text: z
      .string()
      .trim()
      .min(1, 'Write an explanation.')
      .max(10_000, 'An explanation can have at most 10,000 characters.'),
    version,
  }),
);

/** Search follows an edit. If that fails the edit is still saved, and the next build repairs the search. */
async function reindex(db: Db, repositoryId: string, componentId: string): Promise<void> {
  const log = (error: unknown): void => {
    console.error('An edited explanation could not be indexed:', error);
  };
  await saveTexts(db, componentId).catch(log);
  // Not waited for: the first time, the search model is downloaded.
  void embedMissing(db, { repositoryId, componentId }).catch(log);
}

export const mapRoutes = (db: Db) =>
  new Hono()
    .get('/:id/build', one, async (c) => c.json(await readBuild(db, c.req.valid('param').id)))
    .post('/:id/build/stop', one, async (c) => {
      const { id } = c.req.valid('param');
      await stopBuild(db, id);
      return c.json(await readBuild(db, id));
    })
    .post('/:id/build/continue', one, async (c) => {
      const { id } = c.req.valid('param');
      await continueBuild(db, id);
      return c.json(await readBuild(db, id));
    })
    .get('/:id/map', one, async (c) => c.json(await readCodeMap(db, c.req.valid('param').id)))
    .get('/:id/components/:componentId', component, async (c) => {
      const { id, componentId } = c.req.valid('param');
      return c.json(await readComponent(db, id, componentId));
    })
    .get('/:id/components/:componentId/files', component, filePage, async (c) => {
      const { id, componentId } = c.req.valid('param');
      return c.json(await readFiles(db, id, componentId, c.req.valid('query')));
    })
    .put('/:id/components/:componentId/explanation', component, ownText, async (c) => {
      const { id, componentId } = c.req.valid('param');
      const saved = await saveOwnText(db, id, componentId, c.req.valid('json'));
      await reindex(db, id, componentId);
      return c.json(saved);
    })
    .post(
      '/:id/components/:componentId/explanation/keep',
      component,
      validate('json', z.object({ version })),
      async (c) => {
        const { id, componentId } = c.req.valid('param');
        return c.json(await keepOwnText(db, id, componentId, c.req.valid('json')));
      },
    )
    .post('/:id/components/:componentId/explanation/use-claude', component, async (c) => {
      const { id, componentId } = c.req.valid('param');
      const saved = await useClaudeText(db, id, componentId);
      await reindex(db, id, componentId);
      return c.json(saved);
    });
