import { parentPort, workerData } from 'node:worker_threads';
import { listPaths, readSources } from './files.ts';
import { loadReaders } from './parser.ts';
import { readFacts } from './read.ts';
import type { Message, Task } from './reader.ts';

const { kind, dir, skip } = workerData as Task;
const say = (message: Message): void => parentPort?.postMessage(message);
const steps = {
  skip: new Set(skip),
  at: (path: string | null) => {
    say({ at: path });
  },
};

steps.at(null);
if (kind === 'facts') {
  // Here, so its time doesn't count for the first file.
  await loadReaders();
  say({ result: await readFacts(dir, steps) });
} else say({ result: await readSources(dir, await listPaths(dir, steps), steps) });
