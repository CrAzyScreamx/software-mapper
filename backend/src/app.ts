import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ApiError } from 'shared/api';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { requireAgent } from './auth/agent-token.ts';
import { authRoutes } from './auth/routes.ts';
import { requireOwner, requireOwnOrigin } from './auth/session.ts';
import type { Db } from './db/client.ts';
import { env } from './env.ts';
import { GitHubError } from './github/client.ts';
import { webhookRoutes } from './github/routes.ts';
import { lookupRoutes, mcpRoutes } from './lookups/routes.ts';
import { mapRoutes } from './maps/routes.ts';
import { repositoryRoutes } from './repositories/routes.ts';
import { settingsRoutes } from './settings/routes.ts';

const WEB = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
const MAX_BYTES = 1024 * 1024;

const fail = (message: string): ApiError => ({ error: message });

/** `web`: the folder with the built web app. */
export function createApp(db: Db, web = WEB): Hono {
  const app = new Hono();

  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.res ?? c.json(fail(error.message), error.status);
    if (error instanceof GitHubError) return c.json(fail(error.message), 502);
    console.error(`${c.req.method} ${c.req.path}:`, error);
    return c.json(fail('Something went wrong on the server. Its log has the details.'), 500);
  });

  // frontend/Caddyfile has the same headers for the pages in Docker.
  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        // MUI writes its styles into the page.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'"],
        // Vite puts small fonts into the style sheet.
        fontSrc: ["'self'", 'data:'],
        // Setup sends a form to GitHub.
        formAction: ["'self'", env.GITHUB_URL],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
      // Stricter values make browsers hide our own origin in some requests, which requireOwnOrigin needs.
      referrerPolicy: 'strict-origin-when-cross-origin',
      strictTransportSecurity: env.PUBLIC_URL.startsWith('https:'),
    }),
  );

  app.use(compress());

  // For Docker and other watchers. It says nothing about the owner, so it needs no sign-in.
  app.get('/health', async (c) => {
    await db.execute('select 1');
    return c.json({ ok: true });
  });

  // Before the origin check, because GitHub is not a browser. Its signature takes that place.
  app.route('/api/github/webhook', webhookRoutes(db));

  const limitBody = bodyLimit({
    maxSize: MAX_BYTES,
    onError: (c) => c.json(fail('This request is too large.'), 413),
  });
  app.use('/api/*', limitBody, requireOwnOrigin, async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });
  app.route('/api', authRoutes(db));
  // Everything below needs the owner, unknown addresses included.
  app.use('/api/*', requireOwner(db));
  app.route('/api/repositories', repositoryRoutes(db));
  app.route('/api/repositories', mapRoutes(db));
  app.route('/api/repositories', lookupRoutes(db));
  app.route('/api/settings', settingsRoutes(db));

  app.use('/mcp/:repository', limitBody, requireAgent(db));
  app.route('/mcp', mcpRoutes(db));

  app.all('/api/*', (c) => c.json(fail('There is nothing at this address.'), 404));
  app.all('/mcp/*', (c) => c.json(fail('There is nothing at this address.'), 404));
  if (existsSync(web)) {
    app.use('/assets/*', async (c, next) => {
      await next();
      // Vite puts a hash of the content in these names.
      if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable');
    });
    app.use(serveStatic({ root: web }));
    // The web app reads the address itself. A missing file must not look like a page, though.
    const page = serveStatic({ root: web, path: 'index.html' });
    app.get('*', (c, next) => (c.req.path.startsWith('/assets/') ? next() : page(c, next)));
  } else
    console.log(
      'Only the API is served: there is no built web app here. With Docker, the frontend container has it.',
    );
  app.notFound((c) => c.json(fail('There is nothing at this address.'), 404));
  return app;
}
