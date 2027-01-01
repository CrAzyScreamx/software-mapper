import { parentPort, workerData } from 'node:worker_threads';
import type { Answer, Group } from './embed.ts';
import { embedGroup } from './model.ts';

parentPort?.on('message', ({ id, texts }: Group) => {
  embedGroup(workerData as string, texts).then(
    (vectors) => parentPort?.postMessage({ id, vectors } satisfies Answer),
    (error: unknown) =>
      parentPort?.postMessage({
        id,
        error: error instanceof Error ? error.message : 'The search model failed.',
      } satisfies Answer),
  );
});
