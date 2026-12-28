import { zValidator } from '@hono/zod-validator';
import type { ValidationTargets } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';

/** `zValidator`, with errors in the same shape as every other error. */
export function validate<Target extends keyof ValidationTargets, Schema extends z.ZodType>(
  target: Target,
  schema: Schema,
) {
  return zValidator(target, schema, (result) => {
    if (!result.success) {
      const issue = result.error.issues[0];
      const message = issue?.message ?? 'not valid';
      const field = issue?.path.join('.') ?? '';
      // Our own messages are sentences for the owner. Those of zod need the name of the field to make sense.
      throw new HTTPException(400, {
        message: message.endsWith('.') ? message : `${field === '' ? 'Request' : field}: ${message}`,
      });
    }
  });
}
