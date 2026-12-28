import { availableParallelism } from 'node:os';
import { pipeline } from '@huggingface/transformers';
import { expect, test, vi } from 'vitest';
import { embedGroup } from './model.ts';

let running = 0;
let most = 0;

vi.mock('@huggingface/transformers', () => ({
  env: {},
  pipeline: vi.fn(() =>
    Promise.resolve(async (texts: string[]) => {
      most = Math.max(most, ++running);
      await new Promise((done) => setTimeout(done, 5));
      running--;
      if (texts.includes('broken')) throw new Error('broken text');
      return { tolist: () => texts.map((text) => [text.length]), dispose: () => undefined };
    }),
  ),
}));
test('the search model uses at most half the cores, also when asked several things at once', async () => {
  const answers = await Promise.allSettled([
    embedGroup('models', ['a', 'bbb', 'cc']),
    embedGroup('models', ['broken']),
    embedGroup('models', ['dddd']),
  ]);
  expect(answers[0]).toEqual({ status: 'fulfilled', value: [[1], [3], [2]] });
  expect(answers[1]).toMatchObject({ status: 'rejected' });
  // A failed run doesn't hold up the next one.
  expect(answers[2]).toEqual({ status: 'fulfilled', value: [[4]] });
  expect(most).toBe(1);
  const threads = vi.mocked(pipeline).mock.calls[0]?.[2]?.session_options?.intraOpNumThreads;
  expect(threads).toBeGreaterThanOrEqual(1);
  expect(threads).toBeLessThanOrEqual(Math.max(1, availableParallelism() / 2));
});
