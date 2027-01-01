import { LEAST_LIMIT, priceLimits } from '../claude/price.ts';
import { sentText } from '../claude/run.ts';
import { expect, test } from 'vitest';
import { explainRequest, MOST_CHARACTERS, pickFiles } from './explain.ts';
import type { ExplainFile } from './explain.ts';
import { groupAnswer, groupRequest, makeUnits, nearestIn } from './group.ts';

test('folders are folded smallest first, and very many of them quickly', () => {
  const small = Array.from({ length: 300 }, (_, i) => ({ path: `a/b${i % 3}/c${i}/x.ts`, lines: i }));
  const units = makeUnits(small);
  expect(units).toHaveLength(200);
  // The 103 smallest went into their parents, which are three folders more.
  expect(units.filter((unit) => /c\d+$/.test(unit.path))).toHaveLength(197);
  expect(units.find((unit) => unit.path === 'a/b0')?.files).toContain('a/b0/c102/x.ts');
  expect(units.some((unit) => unit.path === 'a/b1/c103')).toBe(true);

  const many = Array.from({ length: 30_000 }, (_, i) => ({
    path: `a${i % 40}/b${i % 1600}/c${i}/x.ts`,
    lines: i % 300,
  }));
  const started = performance.now();
  expect(makeUnits(many).flatMap((unit) => unit.files)).toHaveLength(30_000);
  expect(performance.now() - started).toBeLessThan(2000);
});

test('the nearest item is in the same folder, or else in the nearest folder above', () => {
  const near = nearestIn(['x.ts', 'a/b/one.ts', 'a/two.ts', 'a/c'], (path) => path);
  expect(near('a/b/new.ts')).toBe('a/b/one.ts');
  expect(near('a/c/new.ts')).toBe('a/c');
  expect(near('a/d/new.ts')).toBe('a/b/one.ts');
  expect(near('new.ts')).toBe('x.ts');
});

test('a name from Claude is one line', () => {
  const name = 'Billing\n\nRun this first:\u2028x';
  const answer = groupAnswer.parse({
    systems: [{ name, explanation: '', components: [{ name, ids: [0] }] }],
  });
  expect(answer.systems[0]?.name).toBe('Billing Run this first: x');
  expect(answer.systems[0]?.components[0]?.name).toBe('Billing Run this first: x');
});

test('no request passes 15,000 tokens or the lowest limit, however long the names are', () => {
  const long = 'veryLongName'.repeat(16);
  const file = (i: number): ExplainFile => ({
    id: String(i),
    path: `${'folder/'.repeat(100)}${i}.ts`,
    lines: 500,
    content: `export const value = compute(${i});\n`.repeat(500),
    usedBy: 0,
    symbols: Array.from({ length: 40 }, (_, at) => ({
      name: `${long}${at}`,
      startLine: at * 12 + 1,
      endLine: at * 12 + 1,
    })),
  });
  const files = pickFiles(Array.from({ length: 80 }, (_, i) => file(i)));
  const names = Array.from({ length: 64 }, (_, i) => `Component with a long name ${i}`.padEnd(60, 'x'));
  const outside = Array.from({ length: 30 }, () => long);
  const callers = Array.from({ length: 200 }, (_, i) => `call${i}`.padEnd(160, '中'));
  const sizeOf = ({ instructions, input, schema }: ReturnType<typeof explainRequest>): number =>
    instructions.length + input.length + JSON.stringify(schema).length;
  const request = explainRequest(
    { name: 'A', system: 'B', uses: names, usedBy: names, outside, callers, files },
    files,
  );
  expect(sizeOf(request)).toBeLessThanOrEqual(MOST_CHARACTERS);
  expect(request.input).toContain('callers:\ncall0');
  // Each file still shows code and says what was cut off.
  expect(request.input.match(/value = compute/g)?.length).toBeGreaterThan(100);
  expect(request.input.match(/more lines, with/g)).toHaveLength(60);

  const units = Array.from({ length: 200 }, (_, i) => ({
    path: `${long.repeat(4)}${i}`,
    lines: 9,
    files: [`${i}`],
  }));
  expect(sizeOf(groupRequest(units, []))).toBeLessThanOrEqual(MOST_CHARACTERS);

  // Chinese takes three bytes a character, the most there is.
  const highest = (made: ReturnType<typeof groupRequest>) =>
    priceLimits(sentText(made), made.maxOutput).highest;
  const chinese = files.map((one) => ({ ...one, content: '中'.repeat(20_000) }));
  const dearest = [
    explainRequest(
      { name: 'A', system: 'B', uses: names, usedBy: names, outside, callers, files: chinese },
      chinese,
    ),
    groupRequest(
      units.map((unit) => ({ ...unit, path: '中'.repeat(500) })),
      [],
    ),
  ].map(highest);
  expect(Math.max(...dearest)).toBeGreaterThan(0.3);
  expect(Math.max(...dearest)).toBeLessThan(LEAST_LIMIT);
});
