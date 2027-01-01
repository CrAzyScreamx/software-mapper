import { createHmac, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { repositories } from '../db/schema.ts';
import { noteCommit } from '../jobs/queue.ts';

export function isSigned(body: Uint8Array, signature: string | undefined, secret: string): boolean {
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(signature ?? '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const push = z.object({
  ref: z.string(),
  after: z.string().regex(/^[0-9a-f]{40,64}$/),
  deleted: z.boolean(),
  repository: z.object({ id: z.number().int(), default_branch: z.string() }),
});

/** A repeated delivery names a commit we already know, so it changes nothing. */
export async function receivePush(db: Db, payload: unknown): Promise<void> {
  const { ref, after, deleted, repository } = push.parse(payload);
  if (deleted || ref !== `refs/heads/${repository.default_branch}`) return;
  const [mapped] = await db
    .select({ id: repositories.id })
    .from(repositories)
    .where(eq(repositories.githubId, repository.id));
  if (mapped !== undefined) await noteCommit(db, mapped.id, after);
}
