import { timingSafeEqual } from 'node:crypto';
import type { Session } from 'shared/api';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { hashToken, newToken } from '../db/encryption.ts';
import { owner, type Membership } from '../db/schema.ts';
import { env } from '../env.ts';
import { getApp, getInstallUrl, readMemberships, readOrganizations } from '../github/app.ts';
import { callGitHub, GitHubError } from '../github/client.ts';
import { validate } from '../validate.ts';
import { cookieOptions, endSession, isSignedIn, startSession } from './session.ts';
import { finishSetup, PageError, startSetup } from './setup.ts';

const STATE_COOKIE = 'mapper_state';
const STATE_SECONDS = 600;

/** For addresses GitHub sends the browser to: a page can show the error, a block of JSON can't. */
function errorPage(error: unknown): string {
  if (error instanceof PageError) return `/?error=${error.code}`;
  console.error('Signing in or setup did not work:', error instanceof GitHubError ? error.message : error);
  return `/?error=${error instanceof GitHubError ? 'github' : 'server'}`;
}

/** Trades GitHub's one-time code for the account that signed in and its organizations. The account's token is used once and dropped. */
async function readAccount(
  db: Db,
  code: string,
): Promise<{ id: number; organizations: number[]; memberships: Membership[] }> {
  const app = await getApp(db);
  if (app === null) throw new PageError('notSetUp');
  const answer = await callGitHub(
    `${env.GITHUB_URL}/login/oauth/access_token`,
    z.object({ access_token: z.string().optional() }),
    { method: 'POST', body: { client_id: app.clientId, client_secret: app.clientSecret, code } },
  );
  // GitHub answers 200 for a wrong or old code too.
  if (answer.access_token === undefined) throw new PageError('signInEnded');
  const account = await callGitHub('/user', z.object({ id: z.number().int() }), {
    token: answer.access_token,
  });
  return {
    id: account.id,
    organizations: await readOrganizations(answer.access_token),
    // Only for the list in Settings, so signing in works without it.
    memberships: await readMemberships(answer.access_token).catch((error: unknown) => {
      console.error('Could not read organizations:', error instanceof Error ? error.message : error);
      return [];
    }),
  };
}

export const authRoutes = (db: Db) =>
  new Hono()
    .get('/session', async (c) => {
      const [found] = await db.select({ login: owner.login }).from(owner);
      const session: Session =
        found === undefined
          ? { state: 'setup' }
          : (await isSignedIn(db, c))
            ? { state: 'signedIn', login: found.login }
            : { state: 'signedOut' };
      return c.json(session);
    })
    .post('/setup', validate('json', z.object({ code: z.string().max(100) })), async (c) =>
      c.json(await startSetup(db, c.req.valid('json').code)),
    )
    .get(
      '/github/created',
      validate('query', z.object({ code: z.string().max(200), state: z.string().max(200) })),
      async (c) => {
        const { code, state } = c.req.valid('query');
        try {
          await finishSetup(db, code, state);
          return c.redirect(await getInstallUrl(db));
        } catch (error) {
          return c.redirect(errorPage(error));
        }
      },
    )
    .get('/auth/login', async (c) => {
      const app = await getApp(db);
      if (app === null) return c.redirect('/');
      const state = newToken();
      setCookie(c, STATE_COOKIE, state, { ...cookieOptions, maxAge: STATE_SECONDS });
      const query = new URLSearchParams({
        client_id: app.clientId,
        redirect_uri: `${env.PUBLIC_URL}/api/auth/callback`,
        state,
      });
      return c.redirect(`${env.GITHUB_URL}/login/oauth/authorize?${query.toString()}`);
    })
    .get(
      '/auth/callback',
      validate(
        'query',
        z.object({ code: z.string().max(200).optional(), state: z.string().max(200).default('') }),
      ),
      async (c) => {
        const { code, state } = c.req.valid('query');
        const expected = getCookie(c, STATE_COOKIE);
        deleteCookie(c, STATE_COOKIE, cookieOptions);
        try {
          const same =
            expected !== undefined &&
            timingSafeEqual(Buffer.from(hashToken(expected)), Buffer.from(hashToken(state)));
          if (!same || code === undefined) throw new PageError('signInEnded');
          const account = await readAccount(db, code);
          const [found] = await db.select({ githubId: owner.githubId }).from(owner);
          if (found?.githubId !== account.id) throw new PageError('notOwner');
          await db
            .update(owner)
            .set({ organizations: account.organizations, memberships: account.memberships });
          await startSession(db, c);
          return c.redirect('/');
        } catch (error) {
          return c.redirect(errorPage(error));
        }
      },
    )
    .post('/auth/signout', async (c) => {
      await endSession(db, c);
      return c.body(null, 204);
    });
