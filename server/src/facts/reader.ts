import { Worker } from 'node:worker_threads';
import type { SourceText } from './files.ts';
import type { Facts } from './read.ts';

type Results = { facts: Facts; sources: SourceText[] };
export type Task = { kind: keyof Results; dir: string; skip: string[] };
/** `at`: the file it works on from now, or null for work that is about all files. */
export type Message = { at: string | null } | { result: unknown };

const FILE_MS = 10_000;
/** For steps about all files, such as listing them. */
const STEP_MS = 120_000;
const MOST_SKIPPED = 20;

/**
 * Reads a repository in a thread of its own, because a strange file can keep the reader busy for minutes, and pages,
 * lookups and Stop must keep answering. A file that takes too long is marked as not read, and the reading starts over.
 */
export async function readApart<Kind extends keyof Results>(
  kind: Kind,
  dir: string,
  signal?: AbortSignal,
  fileMs = FILE_MS,
): Promise<Results[Kind]> {
  const skip: string[] = [];
  for (;;) {
    signal?.throwIfAborted();
    const outcome = await readOnce({ kind, dir, skip }, signal, fileMs);
    if ('result' in outcome) return outcome.result as Results[Kind];
    if (outcome.slow === null) throw new Error('Reading the code of this repository took too long.');
    skip.push(outcome.slow);
    if (skip.length > MOST_SKIPPED)
      throw new Error(`More than ${MOST_SKIPPED} files of this repository take too long to read.`);
  }
}

async function readOnce(
  task: Task,
  signal: AbortSignal | undefined,
  fileMs: number,
): Promise<{ result: unknown } | { slow: string | null }> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: task, execArgv: [] });
  let timer: NodeJS.Timeout | undefined;
  let stop: (() => void) | undefined;
  try {
    return await new Promise((resolve, reject) => {
      stop = () => {
        reject(signal?.reason instanceof Error ? signal.reason : new Error('Reading was stopped.'));
      };
      signal?.addEventListener('abort', stop, { once: true });
      worker.on('message', (message: Message) => {
        if ('result' in message) {
          resolve(message);
          return;
        }
        clearTimeout(timer);
        timer = setTimeout(
          () => {
            resolve({ slow: message.at });
          },
          message.at === null ? STEP_MS : fileMs,
        );
      });
      worker.on('error', reject);
      worker.on('exit', () => {
        reject(new Error('Reading the code ended without a result.'));
      });
    });
  } finally {
    clearTimeout(timer);
    if (stop) signal?.removeEventListener('abort', stop);
    await worker.terminate();
  }
}
