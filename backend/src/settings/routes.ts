import type { Settings } from 'shared/api';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { repositories } from '../db/schema.ts';
import { getInstallUrl, getVisibilityUrl, listOrganizations, listRepositories } from '../github/app.ts';
import { validate } from '../validate.ts';
import { chooseClaudeAccess, getSettings, saveClaudeAccess, setMonthlyLimit } from './service.ts';

const KEY = 'This is not a whole key or token. Copy it again, without spaces.';
const LIMIT = 'The monthly limit must be between $0 and $100,000.';
const access = z.enum(['apiKey', 'subscription']);

async function readGitHub(db: Db): Promise<Settings['github']> {
  const [installUrl, visibilityUrl, organizations] = await Promise.all([
    getInstallUrl(db),
    getVisibilityUrl(db),
    listOrganizations(db),
  ]);
  const describe = (found: { name: string }[]) => ({
    repositories: found.length,
    accounts: [...new Set(found.map(({ name }) => name.split('/')[0] ?? name))].sort(),
    installUrl,
    visibilityUrl,
    organizations,
  });
  try {
    return describe(await listRepositories(db));
  } catch (error) {
    // Settings must open while GitHub is down, so describe the mapped ones instead.
    console.error('Could not count repositories:', error instanceof Error ? error.message : error);
    return describe(await db.select({ name: repositories.name }).from(repositories));
  }
}

export const settingsRoutes = (db: Db) => {
  const answer = async () => getSettings(db, await readGitHub(db));
  return new Hono()
    .get('/', async (c) => c.json(await answer()))
    .put(
      '/claude',
      validate(
        'json',
        z.object({
          access,
          value: z.string().trim().min(20, KEY).max(500, KEY).regex(/^\S+$/, KEY),
        }),
      ),
      async (c) => {
        const { access, value } = c.req.valid('json');
        await saveClaudeAccess(db, access, value);
        return c.json(await answer());
      },
    )
    .put('/claude/active', validate('json', z.object({ access })), async (c) => {
      await chooseClaudeAccess(db, c.req.valid('json').access);
      return c.json(await answer());
    })
    .put(
      '/limit',
      validate('json', z.object({ limit: z.number(LIMIT).min(0, LIMIT).max(100_000, LIMIT) })),
      async (c) => {
        await setMonthlyLimit(db, c.req.valid('json').limit);
        return c.json(await answer());
      },
    );
};
