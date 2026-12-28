import { expect, test, vi } from 'vitest';
import { fakeClaude } from './fake.ts';
import { priceLimits } from './price.ts';
import { checkVersion, readAnswer, runClaude, sentText } from './run.ts';
import type { ClaudeRequest } from './run.ts';

const request: ClaudeRequest = {
  instructions: 'Explain.',
  input: 'code',
  schema: { type: 'object' },
  maxOutput: 100,
};
const key = { access: 'apiKey', value: 'fake-key-1234' } as const;

test('a call gets the rules, one credential and an empty folder, and nothing else of the server', async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://secret');
  vi.stubEnv('ANTHROPIC_API_KEY', 'the-server-own-key');
  const { command, calls } = await fakeClaude(
    `export default () => ({ output: { text: 'ok' }, cost: 0.02, weekly: 0.4 })`,
  );
  command.env = { ...command.env, CLAUDE_CODE_DISABLE_FILE_MENTIONS: '0' };
  const answer = await runClaude(command, { access: 'subscription', value: 'token' }, request);
  vi.unstubAllEnvs();
  expect(answer).toEqual({
    outcome: 'answered',
    output: { text: 'ok' },
    cost: 0.02,
    weeklyUse: 0.4,
    message: '',
  });
  const [call] = await calls();
  const env = call?.env ?? {};
  expect(call?.folder).toEqual([]);
  expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe('token');
  expect(env.CLAUDE_CONFIG_DIR).toContain('mapper-claude-');
  expect(env).toMatchObject({
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: '100',
    MAX_STRUCTURED_OUTPUT_RETRIES: '1',
    DISABLE_PROMPT_CACHING: '1',
    // `@/some/file` in repository text would put that file in the request.
    CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1',
  });
  expect(env).not.toHaveProperty('ANTHROPIC_API_KEY');
  expect(env).not.toHaveProperty('DATABASE_URL');
  const flags = call?.flags.join(' ') ?? '';
  for (const flag of [
    '--safe-mode',
    '--tools  --',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--no-session-persistence',
  ])
    expect(flags).toContain(flag);
  expect(flags).not.toContain('--bare');
  expect(call?.budget).toBeCloseTo(priceLimits(sentText(request), 100).budget, 3);
});

test('an answer without a price, and an error that repeats the key', async () => {
  const silent = await fakeClaude('export default () => ({ silent: true })');
  expect(await runClaude(silent.command, key, request)).toMatchObject({ outcome: 'failed', cost: null });
  const loud = await fakeClaude(
    `export default ({ env }) => ({ result: { is_error: true, api_error_status: 500, result: 'bad ' + env.ANTHROPIC_API_KEY } })`,
  );
  expect(await runClaude(loud.command, key, request)).toMatchObject({
    outcome: 'failed',
    message: 'bad [hidden]',
  });
});

test('stopping ends the program at once', async () => {
  const { command } = await fakeClaude('export default () => new Promise((done) => setTimeout(done, 60000))');
  const started = Date.now();
  expect(await runClaude(command, key, request, AbortSignal.timeout(500))).toMatchObject({
    outcome: 'failed',
    cost: null,
  });
  expect(Date.now() - started).toBeLessThan(5000);
});

test.each([
  ['2.1.299 (Claude Code)', null],
  ['2.2.0 (Claude Code)', null],
  ['2.1.298 (Claude Code)', 'Claude Code 2.1.298 on this server is too old'],
  ['2.1.30 (Claude Code)', 'Claude Code 2.1.30 on this server is too old'],
  ['oops', 'could not be read'],
])('version %s: %s', async (version, problem) => {
  const { command } = await fakeClaude('');
  command.env = { ...command.env, FAKE_VERSION: version };
  const check = checkVersion(command, new AbortController().signal);
  await (problem ? expect(check).rejects.toThrow(problem) : check);
});

test('a missing program is said plainly', async () => {
  await expect(runClaude({ file: 'no-such-claude', args: [] }, key, request)).rejects.toThrow(
    'Claude Code is not installed',
  );
});

test.each([
  ['refused', { is_error: true, subtype: 'success', api_error_status: 401, result: 'Invalid API key' }],
  ['refused', { is_error: true, subtype: 'success', result: 'Not logged in · Please run /login' }],
  ['usedUp', { is_error: true, subtype: 'success', api_error_status: 429, result: "You've hit your limit" }],
  [
    'usedUp',
    { is_error: true, subtype: 'success', api_error_status: 400, result: 'Your credit balance is too low' },
  ],
  ['failed', { is_error: true, subtype: 'success', api_error_status: 529, result: 'Overloaded' }],
  [
    'unusable',
    {
      is_error: true,
      subtype: 'success',
      result: "Claude's response exceeded the 150 output token maximum.",
    },
  ],
  ['unusable', { is_error: true, subtype: 'error_max_structured_output_retries' }],
  ['unusable', { is_error: true, subtype: 'error_max_budget_usd', structured_output: { a: 1 } }],
  ['unusable', { is_error: false, subtype: 'success', result: 'Just text' }],
  ['unusable', { is_error: false, subtype: 'success', result: 'Checks authentication and /login.' }],
  ['unusable', { is_error: false, subtype: 'success', result: 'Shows the usage limit.' }],
])('%s: %o', (outcome, line) => {
  expect(
    readAnswer(`noise\n${JSON.stringify({ type: 'result', total_cost_usd: 0.5, ...line })}`),
  ).toMatchObject({ outcome, output: null, cost: 0.5 });
});
