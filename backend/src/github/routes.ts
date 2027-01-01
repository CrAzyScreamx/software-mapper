import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { getApp } from './app.ts';
import { isSigned, receivePush } from './webhook.ts';

/** Far above a normal push. A larger one is found by the check every 15 minutes. */
const MAX_BYTES = 2 * 1024 * 1024;
const SIGNATURE = /^sha256=[0-9a-f]{64}$/;

const notSigned = () => new HTTPException(401, { message: 'The signature is not right.' });

export const webhookRoutes = (db: Db) =>
  new Hono().post(
    '/',
    async (c, next) => {
      // Without a signature there is no reason to read the body at all.
      if (!SIGNATURE.test(c.req.header('x-hub-signature-256') ?? '')) throw notSigned();
      await next();
    },
    bodyLimit({
      maxSize: MAX_BYTES,
      onError: () => {
        throw new HTTPException(413, { message: 'This push is too large.' });
      },
    }),
    async (c) => {
      // The signature covers the exact bytes, so it is checked before anything reads them as JSON.
      const body = new Uint8Array(await c.req.arrayBuffer());
      const app = await getApp(db);
      if (app === null || !isSigned(body, c.req.header('x-hub-signature-256'), app.webhookSecret))
        throw notSigned();
      if (c.req.header('x-github-event') === 'push')
        await receivePush(db, JSON.parse(Buffer.from(body).toString('utf8')));
      return c.body(null, 204);
    },
  );
