import { appendFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeFiles } from '../facts/samples/write.ts';
import type { ClaudeCommand } from './run.ts';

/** What the fake was started with. */
export type FakeCall = {
  input: string;
  instructions: string;
  budget: number;
  flags: string[];
  env: Record<string, string>;
  folder: string[];
};
/** What a fake answers: `output` in a normal result line, changed by `result`. `silent` leaves that line out. */
export type FakeAnswer = {
  output?: unknown;
  cost?: number;
  weekly?: number;
  result?: object;
  silent?: boolean;
};

/** Stands in for Claude Code. `answer` is the source of a module whose default export turns a call into an answer. */
export async function fakeClaude(
  answer: string,
): Promise<{ command: ClaudeCommand; calls: () => Promise<FakeCall[]> }> {
  const dir = await writeFiles({ 'answer.mjs': answer, 'calls.txt': '' });
  const log = join(dir, 'calls.txt');
  return {
    command: {
      file: process.execPath,
      args: [fileURLToPath(import.meta.url)],
      env: { FAKE_CLAUDE: pathToFileURL(join(dir, 'answer.mjs')).href, FAKE_LOG: log },
    },
    calls: async () =>
      (await readFile(log, 'utf8'))
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as FakeCall),
  };
}

async function main(): Promise<void> {
  if (process.argv.includes('--version')) {
    console.log(process.env.FAKE_VERSION ?? '2.1.299 (Claude Code)');
    return;
  }
  let input = '';
  for await (const part of process.stdin) input += String(part);
  const flag = (name: string): string => process.argv[process.argv.indexOf(name) + 1] ?? '';
  const call = {
    input,
    instructions: flag('--system-prompt'),
    budget: Number(flag('--max-budget-usd')),
    flags: process.argv.slice(2),
    env: process.env,
    folder: readdirSync('.'),
  };
  appendFileSync(process.env.FAKE_LOG ?? '', `${JSON.stringify(call)}\n`);
  const module = (await import(process.env.FAKE_CLAUDE ?? '')) as {
    default: (call: object) => FakeAnswer | Promise<FakeAnswer>;
  };
  const { output, cost = 0.01, weekly, result = {}, silent } = await module.default(call);
  const say = (line: object): void => {
    console.log(JSON.stringify(line));
  };
  if (weekly !== undefined) {
    const unifiedWindows = { seven_day: { utilization: weekly } };
    say({
      type: 'rate_limit_event',
      rate_limit_info: { status: 'allowed', rateLimitType: 'seven_day', unifiedWindows },
    });
  }
  if (!silent)
    say({
      type: 'result',
      subtype: 'success',
      is_error: false,
      total_cost_usd: cost,
      structured_output: output,
      ...result,
    });
}

if (import.meta.main) await main();
