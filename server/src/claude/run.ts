import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClaudeAccess } from 'shared/api';
import { MODEL, priceLimits } from './price.ts';

/** The program to start. Tests put a fake one here. */
export type ClaudeCommand = { file: string; args: string[]; env?: Record<string, string | undefined> };
export const CLAUDE: ClaudeCommand = { file: 'claude', args: [] };

export type ClaudeRequest = { instructions: string; input: string; schema: object; maxOutput: number };

/**
 * Claude Code reacts to some words in the input: it repeats what follows an `@` outside the input, as if it came from
 * the owner, and `ultrathink` asks for more thinking. Repository text must stay plain data, so these are broken up.
 */
const plain = (input: string): string => input.replace(/@(?=\S)/g, '@ ').replace(/ultra(?=think)/gi, '$& ');

/** Everything of ours that is billed as input. */
export const sentText = ({ instructions, input, schema }: ClaudeRequest): string =>
  instructions + plain(input) + JSON.stringify(schema);

export type ClaudeAnswer = {
  /**
   * `answered`: `output` follows the schema.
   * `unusable`: Claude ran, but gave nothing we can use.
   * `usedUp`: the owner's Claude plan or credit has run out.
   * `refused`: the key or token was not accepted.
   * `failed`: anything else, such as a lost connection.
   */
  outcome: 'answered' | 'unusable' | 'usedUp' | 'refused' | 'failed';
  output: unknown;
  /** Null when Claude stopped before it reported a price. */
  cost: number | null;
  /** Share of the weekly Claude use that is gone, 0 to 1. */
  weeklyUse: number | null;
  message: string;
};

const TIME_LIMIT = 5 * 60_000;
/** The first version that can be told not to put files named with `@` in a request. */
const OLDEST_VERSION = '2.1.299';
const KEPT_VARIABLES = ['PATH', 'Path', 'SystemRoot', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'LANG'];

type Line = {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  api_error_status?: number | null;
  result?: unknown;
  errors?: unknown;
  structured_output?: unknown;
  total_cost_usd?: number;
  rate_limit_info?: {
    status?: string;
    rateLimitType?: string;
    utilization?: number;
    unifiedWindows?: { seven_day?: { utilization?: number } };
  };
};

function readLines(text: string): Line[] {
  return text.split('\n').flatMap((line) => {
    try {
      // Postgres can't store a zero character, so an answer that holds one would be paid for and lost.
      const value: unknown = JSON.parse(line, (_, part: unknown) =>
        typeof part === 'string' ? part.replaceAll('\0', '') : part,
      );
      return typeof value === 'object' && value !== null ? [value] : [];
    } catch {
      return [];
    }
  });
}

export function readAnswer(output: string, access: ClaudeAccess): ClaudeAnswer {
  const lines = readLines(output);
  const limits = lines.flatMap((line) =>
    line.type === 'rate_limit_event' && line.rate_limit_info ? [line.rate_limit_info] : [],
  );
  const weekly = limits.map(
    (l) =>
      l.unifiedWindows?.seven_day?.utilization ??
      (l.rateLimitType === 'seven_day' ? l.utilization : undefined),
  );
  const weeklyUse = weekly.findLast((use) => use !== undefined) ?? null;
  const last = lines.findLast((line) => line.type === 'result');
  const cost = last?.total_cost_usd ?? null;
  const text = [last?.result, last?.errors].flat().find((part) => typeof part === 'string') ?? '';
  const answer = (outcome: ClaudeAnswer['outcome'], message = text): ClaudeAnswer => ({
    outcome,
    output: null,
    cost,
    weeklyUse,
    message,
  });
  if (!last) return answer('failed', 'Claude stopped without an answer.');
  if (
    !last.is_error &&
    last.subtype === 'success' &&
    last.structured_output !== undefined &&
    last.structured_output !== null
  ) {
    return { ...answer('answered', ''), output: last.structured_output };
  }
  if (text.includes('output token maximum')) return answer('unusable');
  // Without an error the text is Claude's own, and "authentication" in it is only a word about the code.
  const problem = last.is_error ? text : '';
  const status = last.api_error_status;
  if (
    status === 401 ||
    status === 403 ||
    /not logged in|\/login|invalid api key|authentication/i.test(problem)
  )
    return answer('refused');
  // With an API key, 429 only means too many calls this minute. Trying again later helps.
  const planUsedUp =
    access === 'subscription' && (status === 429 || limits.some((limit) => limit.status === 'rejected'));
  if (planUsedUp || /usage limit|credit balance|hit your limit/i.test(problem)) return answer('usedUp');
  if (last.is_error && (status || last.subtype === 'success' || last.subtype === 'error_during_execution'))
    return answer('failed');
  return answer('unusable');
}

const cleanEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    KEPT_VARIABLES.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])),
  );

async function start(
  command: ClaudeCommand,
  flags: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal; input: string },
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command.file, [...command.args, ...flags], {
      cwd: options.cwd,
      env: options.env,
      shell: false,
      windowsHide: true,
      signal: options.signal,
    });
    const parts: Buffer[] = [];
    child.stdout.on('data', (part: Buffer) => parts.push(part));
    child.stderr.resume();
    // Claude may stop before it has read everything, for example when the key is wrong.
    child.stdin.on('error', () => undefined);
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') reject(new Error('Claude Code is not installed on this server.'));
      else if (error.name !== 'AbortError') reject(error);
    });
    child.on('close', () => {
      resolve(Buffer.concat(parts).toString('utf8'));
    });
    child.stdin.end(options.input);
  });
}

/** Refuses a Claude Code that would read files of this server when repository text names them with `@`. */
export async function checkVersion(command: ClaudeCommand, signal: AbortSignal): Promise<void> {
  const output = await start(command, ['--version'], {
    cwd: tmpdir(),
    env: { ...cleanEnv(), ...command.env },
    signal: AbortSignal.any([AbortSignal.timeout(60_000), signal]),
    input: '',
  });
  signal.throwIfAborted();
  const found = /^\d+\.\d+\.\d+/.exec(output.trim())?.[0];
  if (found === undefined)
    throw new Error(`The version of Claude Code could not be read. It must be ${OLDEST_VERSION} or newer.`);
  if (found.localeCompare(OLDEST_VERSION, 'en', { numeric: true }) < 0)
    throw new Error(
      `Claude Code ${found} on this server is too old to be safe. Update it to ${OLDEST_VERSION} or newer.`,
    );
}

/** Makes one Claude call by the rules in plan.md: no tools, no settings, nothing of this server but the credential. */
export async function runClaude(
  command: ClaudeCommand,
  credential: { access: ClaudeAccess; value: string },
  request: ClaudeRequest,
  signal?: AbortSignal,
): Promise<ClaudeAnswer> {
  const folder = await mkdtemp(join(tmpdir(), 'mapper-claude-'));
  const settings = join(folder, 'settings');
  const work = join(folder, 'work');
  await Promise.all([mkdir(settings), mkdir(work)]);
  const env: NodeJS.ProcessEnv = {
    ...cleanEnv(),
    HOME: settings,
    USERPROFILE: settings,
    CLAUDE_CONFIG_DIR: settings,
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(request.maxOutput),
    CLAUDE_CODE_MAX_RETRIES: '3',
    MAX_STRUCTURED_OUTPUT_RETRIES: '1',
    // Every call is different, so writing a cache only makes it dearer.
    DISABLE_PROMPT_CACHING: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    // Only one of the two may be set: an API key wins over a subscription.
    [credential.access === 'apiKey' ? 'ANTHROPIC_API_KEY' : 'CLAUDE_CODE_OAUTH_TOKEN']: credential.value,
    ...command.env,
    // Last, so nothing can turn it off: `@/some/file` in a repository would put that file in the request.
    CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1',
  };
  const flags = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--model',
    MODEL,
    '--effort',
    'low',
    '--safe-mode',
    '--tools',
    '',
    '--strict-mcp-config',
  ];
  flags.push(
    '--disable-slash-commands',
    '--no-session-persistence',
    '--max-budget-usd',
    priceLimits(sentText(request), request.maxOutput).budget.toFixed(4),
  );
  flags.push('--system-prompt', request.instructions, '--json-schema', JSON.stringify(request.schema));
  const stop = AbortSignal.any([AbortSignal.timeout(TIME_LIMIT), ...(signal ? [signal] : [])]);
  try {
    const output = await start(command, flags, { cwd: work, env, signal: stop, input: plain(request.input) });
    const answer = readAnswer(output, credential.access);
    // An error text could repeat the credential.
    return { ...answer, message: answer.message.replaceAll(credential.value, '[hidden]').slice(0, 300) };
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => undefined);
  }
}
