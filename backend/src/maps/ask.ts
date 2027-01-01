import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { priceLimits } from '../claude/price.ts';
import { runClaude, sentText } from '../claude/run.ts';
import type { ClaudeCommand, ClaudeRequest } from '../claude/run.ts';
import type { Db } from '../db/client.ts';
import { builds } from '../db/schema.ts';
import { getClaudeAccess } from '../settings/service.ts';
import { LimitReached, reserve, settle } from './spend.ts';
import type { Tx } from './spend.ts';

const ENOUGH_WEEKLY_USE = 0.9;
/** How long calls under way may take to finish after a stop. They are being paid for, so their results are kept. */
const LAST_CALLS_MS = 20_000;
const MAX_TRIES = 2;

export type Asker = {
  db: Db;
  buildId: string;
  command: ClaudeCommand;
  signal: AbortSignal;
  /** Aborts some time after `signal`, to end calls that take too long. */
  kill: AbortSignal;
};

export function makeAsker(
  db: Db,
  buildId: string,
  command: ClaudeCommand,
  signal: AbortSignal,
): Asker & { close: () => void } {
  const kill = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const onStop = (): void => {
    timer = setTimeout(() => {
      kill.abort();
    }, LAST_CALLS_MS);
  };
  signal.addEventListener('abort', onStop, { once: true });
  const close = (): void => {
    signal.removeEventListener('abort', onStop);
    clearTimeout(timer);
  };
  return { db, buildId, command, signal, kill: kill.signal, close };
}

/**
 * The only way maps talk to Claude: checks the limits, makes the call, and saves its price and result together.
 * Returns false when Claude gave nothing usable twice.
 */
export async function ask<Output>(
  asker: Asker,
  request: ClaudeRequest,
  schema: z.ZodType<Output>,
  save: (tx: Tx, output: Output) => Promise<void>,
): Promise<boolean> {
  const { db, buildId, command, signal, kill } = asker;
  const { highest } = priceLimits(sentText(request), request.maxOutput);
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    signal.throwIfAborted();
    const access = await getClaudeAccess(db);
    if (!access) throw new Error('Connect Claude on the Settings page first.');
    const [build] = await db
      .select({ weeklyUse: builds.weeklyUse })
      .from(builds)
      .where(eq(builds.id, buildId));
    if (access.access === 'subscription' && (build?.weeklyUse ?? 0) >= ENOUGH_WEEKLY_USE) {
      throw new LimitReached(
        `${Math.round((build?.weeklyUse ?? 0) * 100)}% of your weekly Claude use is gone, so the build paused.`,
      );
    }
    const reason = await reserve(db, buildId, highest);
    if (reason) throw new LimitReached(reason);

    const answer = await runClaude(command, access, request, kill).catch(async (error: unknown) => {
      // The program never started, so nothing was spent.
      await db.transaction((tx) => settle(tx, buildId, highest, 0, null));
      throw error;
    });
    const parsed = answer.outcome === 'answered' ? schema.safeParse(answer.output) : null;
    // A refused key costs nothing, even when Claude Code reports no price for it.
    const cost = answer.cost ?? (answer.outcome === 'refused' ? 0 : null);
    const pay = (tx: Tx): Promise<void> =>
      settle(tx, buildId, highest, cost, access.access === 'subscription' ? answer.weeklyUse : null);
    await db
      .transaction(async (tx) => {
        await pay(tx);
        if (parsed?.success) await save(tx, parsed.data);
      })
      .catch(async (error: unknown) => {
        // The call was paid for, whether or not its result could be saved.
        await db.transaction(pay);
        throw error;
      });
    if (parsed?.success) return true;
    if (answer.outcome === 'usedUp')
      throw new LimitReached(`Claude's own limit is reached: ${answer.message}`);
    if (answer.outcome === 'refused')
      throw new Error(
        `Claude did not accept the ${access.access === 'apiKey' ? 'API key' : 'subscription token'}. Check it on the Settings page.`,
      );
    if (answer.outcome === 'failed') {
      signal.throwIfAborted();
      throw new Error(`Claude could not answer: ${answer.message}`);
    }
  }
  return false;
}
