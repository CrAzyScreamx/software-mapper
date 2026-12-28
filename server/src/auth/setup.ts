import { randomBytes } from 'node:crypto';
import type { SetupForm } from 'shared/api';
import { and, eq, gt, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { hashToken, newToken } from '../db/encryption.ts';
import { githubApp, owner, setup } from '../db/schema.ts';
import { env } from '../env.ts';
import { appManifest, fetchCreatedApp } from '../github/app.ts';

/** No 0, 1, I or O, which are easy to mix up. 32 characters, so 20 of them hold 100 random bits. */
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export async function hasOwner(db: Db): Promise<boolean> {
  return (await db.$count(owner)) > 0;
}

/** Until there is an owner, each start prints a new code and ends the one before. */
export async function printSetupCode(db: Db, print: (line: string) => void = console.log): Promise<void> {
  if (await hasOwner(db)) return;
  const letters = Array.from(randomBytes(20), (byte) => LETTERS[byte % 32]).join('');
  const values = { codeHash: hashToken(letters), stateHash: null, stateExpiresAt: null };
  await db.insert(setup).values(values).onConflictDoUpdate({ target: setup.id, set: values });
  print(`Setup code: ${letters.match(/.{5}/g)?.join('-') ?? ''}`);
  print(`Open ${env.PUBLIC_URL} and enter it to become the owner. It works once.`);
}

const FREE_TRIES = 5;
const LONGEST_WAIT_S = 60;
const MOST_ADDRESSES = 1000;
/** Kept per address, so a stranger who guesses can't lock the owner out. */
const wrongCodes = new Map<string, { count: number; waitUntil: number }>();

function slowDown(address: string): void {
  const seconds = Math.ceil(((wrongCodes.get(address)?.waitUntil ?? 0) - Date.now()) / 1000);
  if (seconds > 0)
    throw new HTTPException(429, { message: `Too many wrong codes. Try again in ${seconds} seconds.` });
}

/** From the fifth wrong code on, each one doubles the wait: 2 seconds, 4, 8, up to a minute. */
function countWrongCode(address: string): void {
  const count = (wrongCodes.get(address)?.count ?? 0) + 1;
  const wait = count < FREE_TRIES ? 0 : Math.min(2 ** (count - FREE_TRIES + 1), LONGEST_WAIT_S);
  // ponytail: forgets everyone when full. The code is too long to guess anyway; this only keeps memory small.
  if (wrongCodes.size >= MOST_ADDRESSES) wrongCodes.clear();
  wrongCodes.set(address, { count, waitUntil: Date.now() + wait * 1000 });
}

/** Uses up the code and starts GitHub's app form. */
export async function startSetup(db: Db, code: string, address: string): Promise<SetupForm> {
  slowDown(address);
  const state = newToken();
  const typed = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const used = await db
    .update(setup)
    .set({ codeHash: null, stateHash: hashToken(state), stateExpiresAt: sql`now() + interval '1 hour'` })
    .where(eq(setup.codeHash, hashToken(typed)))
    .returning({ id: setup.id });
  if (used.length === 0 || (await hasOwner(db))) {
    countWrongCode(address);
    throw new HTTPException(403, {
      message: 'This code is not right, or was used before. Restart the server to get a new one.',
    });
  }
  wrongCodes.delete(address);
  return { postUrl: `${env.GITHUB_URL}/settings/apps/new?state=${state}`, manifest: appManifest(), state };
}

/** Saves the app GitHub made. The account that made it becomes the owner. */
export async function finishSetup(db: Db, code: string, state: string): Promise<void> {
  const used = await db
    .update(setup)
    .set({ stateHash: null, stateExpiresAt: null })
    .where(and(eq(setup.stateHash, hashToken(state)), gt(setup.stateExpiresAt, sql`now()`)))
    .returning({ id: setup.id });
  if (used.length === 0)
    throw new HTTPException(403, { message: 'This setup has ended. Restart the server to get a new code.' });
  try {
    const created = await fetchCreatedApp(code);
    if (created.owner.type !== 'User')
      throw new HTTPException(400, {
        message: 'Create the app on your own GitHub account, not an organization.',
      });
    await db.transaction(async (tx) => {
      // Both tables hold one row at most, so a second owner fails here.
      await tx.insert(owner).values({ githubId: created.owner.id, login: created.owner.login });
      await tx.insert(githubApp).values(created.app);
      await tx.delete(setup);
    });
  } catch (error) {
    console.error('Setup did not finish. Here is a new code.');
    await printSetupCode(db);
    throw error;
  }
}
