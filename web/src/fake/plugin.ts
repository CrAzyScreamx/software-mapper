import type { Plugin } from 'vite';
import { createFakeApi, type Scenario } from './api.ts';

/** Serves the fake API. Open `/api/fake/<scenario>` to start again in another state. Each browser has its own. */
export function fakeApi(): Plugin {
  const visitors = new Map<string, ReturnType<typeof createFakeApi>>();
  return {
    name: 'fake-api',
    configureServer({ middlewares }) {
      middlewares.use('/api', (request, response) => {
        const url = request.url ?? '/';
        const scenario = url.match(/^\/fake\/(\w+)/)?.[1];
        if (scenario || url.startsWith('/auth/login')) {
          const id = crypto.randomUUID();
          visitors.set(id, createFakeApi((scenario ?? 'normal') as Scenario));
          response.writeHead(302, { Location: '/', 'Set-Cookie': `fake=${id}; Path=/` }).end();
          return;
        }
        const id = request.headers.cookie?.match(/fake=([\w-]+)/)?.[1] ?? '';
        const answer = visitors.get(id) ?? createFakeApi();
        visitors.set(id, answer);
        let text = '';
        request.on('data', (part: Buffer) => (text += part.toString()));
        request.on('end', () => {
          const { status, body } = answer(
            request.method ?? 'GET',
            url,
            text ? (JSON.parse(text) as Record<string, unknown>) : {},
          );
          response
            .writeHead(status, { 'Content-Type': 'application/json' })
            .end(body === undefined ? undefined : JSON.stringify(body));
        });
      });
    },
  };
}
