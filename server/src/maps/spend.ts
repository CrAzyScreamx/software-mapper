import { and, eq, gt, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { builds } from '../db/schema.ts';
import { addSpending, getMonth } from '../settings/service.ts';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** The build ends here with state "limit". What is finished stays. */
export class LimitReached extends Error {}

const dollars = (amount: number): string => `$${amount.toFixed(2).replace(/\.00$/, '')}`;

/**
 * Holds the highest price of a call before it is made. Returns the reason when that could pass a limit.
 * The row lock makes calls that start together wait for each other.
 */
export async function reserve(db: Db, buildId: string, highest: number): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [build] = await tx.select().from(builds).where(eq(builds.id, buildId)).for('update');
    if (!build) return 'This build no longer exists.';
    // Stop may be pressed after the last look at the signal, and nothing may be paid for after it.
    if (build.state === 'stopped') throw new Error('This build was stopped.');
    const month = await getMonth(tx);
    if (build.spent + build.reserved + highest > build.limit) {
      return `The next step could pass the limit of ${dollars(build.limit)} for this build.`;
    }
    if (month.spent + build.reserved + highest > month.limit) {
      return `The next step could pass the monthly limit of ${dollars(month.limit)}.`;
    }
    await tx
      .update(builds)
      .set({ reserved: sql`${builds.reserved} + ${highest}` })
      .where(eq(builds.id, buildId));
    return null;
  });
}

/**
 * Replaces what was held by the real price. Without a price, the call counts as the highest one. When the map was
 * deleted meanwhile, deleteMap() already counted what was held, so only the difference is left.
 */
export async function settle(
  tx: Tx,
  buildId: string,
  highest: number,
  cost: number | null,
  weeklyUse: number | null,
): Promise<void> {
  const found = await tx
    .update(builds)
    .set({
      reserved: sql`greatest(0, ${builds.reserved} - ${highest})`,
      spent: sql`${builds.spent} + ${cost ?? highest}`,
      ...(weeklyUse === null ? {} : { weeklyUse }),
    })
    .where(eq(builds.id, buildId))
    .returning({ id: builds.id });
  await addSpending(tx, (cost ?? highest) - (found.length === 0 ? highest : 0));
}

/**
 * Money still held belongs to calls that were cut off by a crash. They may have been paid, so they count.
 * Only call it while no call is under way: for one repository, or for all of them when the server starts.
 */
export async function settleLost(db: Db, repositoryId?: string): Promise<void> {
  await db.transaction(async (tx) => {
    const lost = await tx
      .select({ id: builds.id, reserved: builds.reserved })
      .from(builds)
      .where(
        and(
          gt(builds.reserved, 0),
          repositoryId === undefined ? undefined : eq(builds.repositoryId, repositoryId),
        ),
      )
      .for('update');
    for (const { id, reserved } of lost) await settle(tx, id, reserved, null, null);
  });
}
