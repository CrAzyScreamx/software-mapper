import { expect, test } from 'vitest';
import { writeFiles, writeSample } from '../facts/samples/write.ts';
import { estimateBuild, guessCost } from './estimate.ts';

const code = Array.from({ length: 1000 }, (_, i) => `export const value${i} = compute(${i});`).join('\n');
const folder = (name: string, count: number): Record<string, string> =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`${name}/file${i}.ts`, code]));

test('the estimate grows with the code, and little with its tests', async () => {
  const small = await estimateBuild(await writeFiles(folder('src', 6)));
  const large = await estimateBuild(await writeFiles(folder('src', 24)));
  const tested = await estimateBuild(await writeFiles({ ...folder('src', 6), ...folder('tests', 18) }));
  expect(small.lines).toBe(6000);
  expect(large.cost).toBeGreaterThan(2.5 * small.cost);
  expect(tested.cost).toBeGreaterThan(small.cost);
  expect(tested.cost).toBeLessThan(large.cost * 0.75);
  expect(tested.folders).toEqual([
    { path: 'tests', lines: 18_000 },
    { path: 'src', lines: 6000 },
  ]);
});

test.each(['shop', 'booking'] as const)(
  'the list shows about the same price as the estimate for %s',
  async (sample) => {
    const { lines, cost } = await estimateBuild(await writeSample(sample));
    expect(Math.abs(guessCost(lines) - cost)).toBeLessThanOrEqual(0.03);
  },
);

test('a repository without code costs nothing', async () => {
  expect((await estimateBuild(await writeFiles({ 'README.md': '# Hi' }))).cost).toBe(0);
  expect(guessCost(0)).toBe(0);
  expect(guessCost(10_000)).toBeGreaterThan(0.1);
});
