import { timingSafeEqual } from 'node:crypto';
import type { Session } from 'shared/api';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { hashToken, newToken } from '../db/encryption.ts';
import { owner } from '../db/schema.ts';
import { env } from '../env.ts';
import { getApp, getInstallUrl } from '../github/app.ts';
import { callGitHub, GitHubError } from '../github/client.ts';
import { validate } from '../validate.ts';
import { cookieOptions, endSession, isSignedIn, startSession } from './session.ts';
import { finishSetup, startSetup } from './setup.ts';

const STATE_COOKIE = 'mapper_state';
const STATE_SECONDS = 600;

/** Behind a proxy everyone has the proxy's address. A header with the real one could be made up, so it isn't used. */
const addressOf = (c: Context): string =>
  // Tests call the app without a connection.
  c.env === undefined || !('incoming' in (c.env as object)) ? '' : (getConnInfo(c).remote.address ?? '');

/** For addresses GitHub sends the browser to: a page can show the error, a block of JSON can't. */
function errorPage(error: unknown): string {
  const known = error instanceof HTTPException || error instanceof GitHubError;
  if (!known) console.error(error);
  const message = known ? error.message : 'Something went wrong on the server. Its log has the details.';
  return `/?${new URLSearchParams({ error: message }).toString()}`;
}

/** Trades GitHub's one-time code for the account that signed in. The account's token is used once and dropped. */
async function readAccount(db: Db, code: string): Promise<number> {
  const app = await getApp(db);
  if (app === null) throw new HTTPException(409, { message: 'Set up the app first.' });
  const answer = await callGitHub(
    `${env.GITHUB_URL}/login/oauth/access_token`,
    z.object({ access_token: z.string().optional() }),
    { method: 'POST', body: { client_id: app.clientId, client_secret: app.clientSecret, code } },
  );
  // GitHub answers 200 for a wrong or old code too.
  if (answer.access_token === undefined)
    throw new HTTPException(403, { message: 'This sign-in has ended. Try again.' });
  const account = await callGitHub('/user', z.object({ id: z.number().int() }), {
    token: answer.access_token,
  });
  return account.id;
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
      c.json(await startSetup(db, c.req.valid('json').code, addressOf(c))),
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
          if (!same || code === undefined)
            throw new HTTPException(403, { message: 'This sign-in has ended. Try again.' });
          const accountId = await readAccount(db, code);
          const [found] = await db.select({ githubId: owner.githubId }).from(owner);
          if (found?.githubId !== accountId)
            throw new HTTPException(403, { message: 'This GitHub account is not the owner of this server.' });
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
