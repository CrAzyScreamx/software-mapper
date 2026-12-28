import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { getApp } from './app.ts';
import { isSigned, receivePush } from './webhook.ts';

/** GitHub's own maximum. */
const MAX_BYTES = 25 * 1024 * 1024;

export const webhookRoutes = (db: Db) =>
  new Hono().post('/', bodyLimit({ maxSize: MAX_BYTES }), async (c) => {
    // The signature covers the exact bytes, so it is checked before anything reads them as JSON.
    const body = new Uint8Array(await c.req.arrayBuffer());
    const app = await getApp(db);
    if (app === null || !isSigned(body, c.req.header('x-hub-signature-256'), app.webhookSecret))
      throw new HTTPException(401, { message: 'The signature is not right.' });
    if (c.req.header('x-github-event') === 'push')
      await receivePush(db, JSON.parse(Buffer.from(body).toString('utf8')));
    return c.body(null, 204);
  });
