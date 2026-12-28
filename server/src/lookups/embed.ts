import { resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { env } from '../env.ts';

export type Group = { id: number; texts: string[] };
export type Answer = { id: number; vectors: number[][] } | { id: number; error: string };
type Waiting = { resolve: (vectors: number[][]) => void; reject: (error: Error) => void };

/** The model was trained to find passages for questions that start like this. */
const QUESTION = 'Represent this sentence for searching relevant passages: ';
const AT_ONCE = 16;

let thread: { worker: Worker; waiting: Map<number, Waiting> } | undefined;
let lastId = 0;

/** The model keeps its thread busy for seconds, and pages, lookups and Stop must keep answering. */
function start(): NonNullable<typeof thread> {
  const waiting = new Map<number, Waiting>();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    workerData: resolve(env.DATA_DIR, 'models'),
    execArgv: [],
  });
  const started = { worker, waiting };
  const end = (error: Error): void => {
    // The next text starts a new one.
    if (thread === started) thread = undefined;
    for (const one of waiting.values()) one.reject(error);
    waiting.clear();
  };
  worker.on('message', (answer: Answer) => {
    const one = waiting.get(answer.id);
    waiting.delete(answer.id);
    // An idle model must not keep a program alive that is otherwise done.
    if (waiting.size === 0) worker.unref();
    if ('error' in answer) one?.reject(new Error(answer.error));
    else one?.resolve(answer.vectors);
  });
  worker.on('error', (error) => {
    end(error instanceof Error ? error : new Error('The search model failed.'));
  });
  worker.on('exit', () => {
    end(new Error('The search model stopped.'));
  });
  return started;
}

function embedGroup(texts: string[]): Promise<number[][]> {
  thread ??= start();
  const { worker, waiting } = thread;
  const id = ++lastId;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.ref();
    worker.postMessage({ id, texts } satisfies Group);
  });
}

/** Sends one group at a time, so a question waits for one group at most per caller. */
export async function embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  // Texts of the same length together, because each group is filled up to its longest.
  const order = texts.map((_, i) => i).sort((a, b) => (texts[a]?.length ?? 0) - (texts[b]?.length ?? 0));
  const vectors: number[][] = [];
  for (let i = 0; i < order.length; i += AT_ONCE) {
    signal?.throwIfAborted();
    const group = order.slice(i, i + AT_ONCE);
    (await embedGroup(group.map((at) => texts[at] ?? ''))).forEach((vector, at) => {
      vectors[group[at] ?? 0] = vector;
    });
  }
  return vectors;
}

export const embedQuestion = async (question: string): Promise<number[]> =>
  (await embed([QUESTION + question]))[0] ?? [];
