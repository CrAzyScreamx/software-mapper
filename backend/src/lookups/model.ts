import { availableParallelism } from 'node:os';
import { env as model, pipeline } from '@huggingface/transformers';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';

/** Vectors of another model can't be compared with these: a change here needs a migration that empties `embedding`. */
const NAME = 'onnx-community/granite-embedding-small-english-r2-ONNX';
/** Half the cores, so the database and Claude calls still get theirs while a repository is indexed. */
const THREADS = Math.max(1, Math.floor(availableParallelism() / 2));

let loading: Promise<FeatureExtractionPipeline> | undefined;

/** Downloaded once into `folder`, then always read from there. Code never leaves this server. */
function load(folder: string): Promise<FeatureExtractionPipeline> {
  model.cacheDir = folder;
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

/** Groups take turns: each one that overlaps would add threads of its own. Keeps its thread busy, so embed.ts runs it apart. */
export async function embedGroup(folder: string, texts: string[]): Promise<number[][]> {
  const extract = await load(folder);
  const run = last.then(async () => {
    const result = await extract(texts, { pooling: 'cls', normalize: true });
    const vectors = result.tolist() as number[][];
    result.dispose();
    return vectors;
  });
  last = run.catch(() => undefined);
  return run;
}
