import type { ClaudeAccess, Settings } from 'shared/api';
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { decrypt, encrypt } from '../db/encryption.ts';
import type { Db } from '../db/client.ts';
import { builds, settings, spending } from '../db/schema.ts';

const TOKEN_LIFE_DAYS = 365;
const COLUMN = { apiKey: 'apiKeyEncrypted', subscription: 'subscriptionTokenEncrypted' } as const;

/** The connection, or a transaction on it. */
type Connection = Pick<Db, 'select' | 'insert' | 'update'>;

async function readSettings(db: Connection): Promise<typeof settings.$inferSelect> {
  const [found] = await db.select().from(settings);
  if (found !== undefined) return found;
  await db.insert(settings).values({}).onConflictDoNothing();
  return readSettings(db);
}

/** The credential in use, decrypted. Never log it. */
export async function getClaudeAccess(
  db: Connection,
): Promise<{ access: ClaudeAccess; value: string } | null> {
  const row = await readSettings(db);
  const access = row.claudeAccess;
  const encrypted = access === null ? null : row[COLUMN[access]];
  if (access === null || encrypted === null) return null;
  return { access, value: decrypt(encrypted, COLUMN[access]) };
}

export async function saveClaudeAccess(db: Connection, access: ClaudeAccess, value: string): Promise<void> {
  const isToken = value.startsWith('sk-ant-oat');
  if (access === 'apiKey' && (isToken || !value.startsWith('sk-ant-')))
    throw new HTTPException(400, { message: 'This is not an API key. It should start with sk-ant-api.' });
  if (access === 'subscription' && !isToken)
    throw new HTTPException(400, {
      message: 'This is not a subscription token. Create one with "claude setup-token".',
    });

  const encrypted = encrypt(value, COLUMN[access]);
  const until = new Date();
  until.setUTCDate(until.getUTCDate() + TOKEN_LIFE_DAYS);
  await readSettings(db);
  await db
    .update(settings)
    .set(
      access === 'apiKey'
        ? { claudeAccess: access, apiKeyEncrypted: encrypted, apiKeyEnding: value.slice(-4) }
        : { claudeAccess: access, subscriptionTokenEncrypted: encrypted, subscriptionUntil: until },
    );
}

export async function chooseClaudeAccess(db: Connection, access: ClaudeAccess): Promise<void> {
  const row = await readSettings(db);
  if (row[COLUMN[access]] === null)
    throw new HTTPException(409, {
      message: access === 'apiKey' ? 'Add an API key first.' : 'Add a subscription token first.',
    });
  await db.update(settings).set({ claudeAccess: access });
}

export async function setMonthlyLimit(db: Connection, limit: number): Promise<void> {
  await readSettings(db);
  await db.update(settings).set({ monthlyLimit: limit });
}

const currentMonth = (): string => new Date().toISOString().slice(0, 7);

export async function getMonth(db: Connection): Promise<Settings['spending']> {
  const month = currentMonth();
  const { monthlyLimit } = await readSettings(db);
  const [row] = await db.select().from(spending).where(eq(spending.month, month));
  return { month, spent: row?.spent ?? 0, limit: monthlyLimit };
}

export async function addSpending(db: Connection, amount: number): Promise<void> {
  await db
    .insert(spending)
    .values({ month: currentMonth(), spent: amount })
    .onConflictDoUpdate({ target: spending.month, set: { spent: sql`${spending.spent} + excluded.spent` } });
}

/** As the newest build saw it. After a week it says nothing any more. */
async function readWeeklyUse(db: Connection): Promise<number | null> {
  const seen = sql`coalesce(${builds.finishedAt}, now())`;
  const [build] = await db
    .select({ weeklyUse: builds.weeklyUse })
    .from(builds)
    .where(and(isNotNull(builds.weeklyUse), sql`${seen} > now() - interval '7 days'`))
    .orderBy(desc(seen))
    .limit(1);
  return build?.weeklyUse ?? null;
}

export async function getSettings(db: Connection, github: Settings['github']): Promise<Settings> {
  const row = await readSettings(db);
  return {
    claude: {
      active: row.claudeAccess,
      apiKeyEnding: row.apiKeyEnding,
      subscriptionUntil: row.subscriptionUntil?.toISOString() ?? null,
      weeklyUse: row.claudeAccess === 'subscription' ? await readWeeklyUse(db) : null,
    },
    spending: await getMonth(db),
    github,
  };
}
