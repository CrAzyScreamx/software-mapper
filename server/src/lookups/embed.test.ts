import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';
import { embed } from './embed.ts';

// The real search model, kept in the data folder so it is downloaded only once.
vi.mock(import('../env.ts'), async (original) => {
  const { env, parseEnv } = await original();
  return { env: { ...env, DATA_DIR: fileURLToPath(new URL('../../data', import.meta.url)) }, parseEnv };
});

test('the server keeps answering while the model works, and each text gets its own vector', async () => {
  await embed(['warm up']);
  const long = Array.from(
    { length: 48 },
    (_, i) => `text ${i} ${'const value = compute(input); '.repeat(60)}`,
  );
  let last = performance.now();
  let longest = 0;
  const timer = setInterval(() => {
    longest = Math.max(longest, performance.now() - last);
    last = performance.now();
  }, 5);
  const [vectors, [alone]] = await Promise.all([embed([...long, 'a cat']), embed(['a cat'])]);
  clearInterval(timer);
  expect(vectors).toHaveLength(49);
  const closeness = (alone ?? []).reduce((sum, x, i) => sum + x * (vectors[48]?.[i] ?? 0), 0);
  expect(closeness).toBeGreaterThan(0.98);
  // On this thread one group blocks for 400 ms and more.
  expect(longest).toBeLessThan(250);
});
