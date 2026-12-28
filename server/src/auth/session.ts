import { and, eq, gt, lt, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { defineMiddleware } from 'hono/handler';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { hashToken, newToken } from '../db/encryption.ts';
import { sessions } from '../db/schema.ts';
import { env } from '../env.ts';

const COOKIE = 'mapper_session';
const DAYS = 30;

export const cookieOptions = {
  httpOnly: true,
  sameSite: 'Lax',
  secure: env.PUBLIC_URL.startsWith('https:'),
  path: '/',
} as const;

/** Only call this for the owner: a session holds no name, it simply is the owner's. */
export async function startSession(db: Db, c: Context): Promise<void> {
  const token = newToken();
  await db.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
  await db
    .insert(sessions)
    .values({ tokenHash: hashToken(token), expiresAt: sql`now() + make_interval(days => ${DAYS})` });
  setCookie(c, COOKIE, token, { ...cookieOptions, maxAge: DAYS * 24 * 3600 });
}

export async function isSignedIn(db: Db, c: Context): Promise<boolean> {
  const token = getCookie(c, COOKIE);
  if (token === undefined) return false;
  const found = await db.$count(
    sessions,
    and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, sql`now()`)),
  );
  return found > 0;
}

export async function endSession(db: Db, c: Context): Promise<void> {
  const token = deleteCookie(c, COOKIE, cookieOptions);
  if (token !== undefined) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export const requireOwner = (db: Db) =>
  defineMiddleware(async (c, next) => {
    if (!(await isSignedIn(db, c))) throw new HTTPException(401, { message: 'Sign in first.' });
    await next();
  });

/** Browsers always send `Origin` with a request that changes something, and a page can't fake it. */
export const requireOwnOrigin = defineMiddleware(async (c, next) => {
  const reads = c.req.method === 'GET' || c.req.method === 'HEAD';
  if (!reads && c.req.header('origin') !== env.PUBLIC_URL)
    throw new HTTPException(403, { message: `Open the app at ${env.PUBLIC_URL} to change something.` });
  await next();
});
