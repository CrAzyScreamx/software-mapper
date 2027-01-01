import { Hono } from 'hono';
import { expect, test } from 'vitest';
import type { AgentEnv } from '../auth/agent-token.ts';
import type { Db } from '../db/client.ts';
import { mcpRoutes } from './routes.ts';

const VERSION = '2026-07-28';
const SKILL = 'skill://check-the-code/SKILL.md';

// Skills never touch the database, so there is none.
const app = new Hono<AgentEnv>()
  .use(async (c, next) => {
    c.set('repositoryId', 'any');
    await next();
  })
  .route('/mcp', mcpRoutes(undefined as unknown as Db));

async function call(method: string, params: { uri?: string } = {}): Promise<string> {
  const response = await app.request('/mcp/shop', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': VERSION,
      'Mcp-Method': method,
      ...(params.uri ? { 'Mcp-Name': params.uri } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': VERSION,
          'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  });
  const text = await response.text();
  expect(response.status, text).toBe(200);
  return text;
}

test('an agent finds the skill next to the tool', async () => {
  expect(await call('server/discover')).toContain('io.modelcontextprotocol/skills');
  expect(await call('skills/list')).toContain(SKILL);
  expect(await call('skills/get', { uri: SKILL })).toContain('check-the-code');
  expect(await call('resources/read', { uri: SKILL })).toContain('# Check the code');
  expect(await call('tools/list')).toContain('"lookup"');
});
