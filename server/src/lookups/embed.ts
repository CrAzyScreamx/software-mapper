import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { env as model, pipeline } from '@huggingface/transformers';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import { env } from '../env.ts';

const NAME = 'Xenova/bge-small-en-v1.5';
/** The model was trained to find passages for questions that start like this. */
const QUESTION = 'Represent this sentence for searching relevant passages: ';
const AT_ONCE = 16;
/** Half the cores, so pages and agents still get answers while a repository is indexed. */
const THREADS = Math.max(1, Math.floor(availableParallelism() / 2));

let loading: Promise<FeatureExtractionPipeline> | undefined;

/** Downloaded once into the data folder, then always read from there. Code never leaves this server. */
function load(): Promise<FeatureExtractionPipeline> {
  model.cacheDir = resolve(env.DATA_DIR, 'models');
  loading ??= pipeline('feature-extraction', NAME, {
    dtype: 'q8',
    session_options: { intraOpNumThreads: THREADS, interOpNumThreads: 1 },
  }).catch((error: unknown) => {
    loading = undefined;
    console.error('Search model:', error);
    throw new Error(
      'The search model could not be loaded. The first time, this server needs to reach huggingface.co.',
    );
  });
  return loading;
}

let last: Promise<unknown> = Promise.resolve();

/** Runs take turns: each one that overlaps would add a thread of its own. A question waits for one group at most per caller. */
function inTurn<Result>(run: () => Promise<Result>): Promise<Result> {
  const result = last.then(run);
  last = result.catch(() => undefined);
  return result;
}

export async function embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  const extract = await load();
  // Texts of the same length together, because each group is filled up to its longest.
  const order = texts.map((_, i) => i).sort((a, b) => (texts[a]?.length ?? 0) - (texts[b]?.length ?? 0));
  const vectors: number[][] = [];
  for (let i = 0; i < order.length; i += AT_ONCE) {
    signal?.throwIfAborted();
    const group = order.slice(i, i + AT_ONCE);
    const result = await inTurn(() =>
      extract(
        group.map((at) => texts[at] ?? ''),
        { pooling: 'cls', normalize: true },
      ),
    );
    (result.tolist() as number[][]).forEach((vector, at) => {
      vectors[group[at] ?? 0] = vector;
    });
    result.dispose();
  }
  return vectors;
}

export const embedQuestion = async (question: string): Promise<number[]> =>
  (await embed([QUESTION + question]))[0] ?? [];
