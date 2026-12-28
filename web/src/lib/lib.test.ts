import { expect, test } from 'vitest';
import { amount } from './amount.ts';
import { ago, monthName, shortNames } from './format.ts';
import { color } from './palette.ts';
import { sure } from './sure.ts';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, share: number) =>
  rgb(a).map((value, i) => value * share + sure(rgb(b)[i]) * (1 - share));
const luminance = (channels: number[]) =>
  channels
    .map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * sure([0.2126, 0.7152, 0.0722][i]), 0);
const contrast = (a: number[], b: number[]) => {
  const [low, high] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (sure(high) + 0.05) / (sure(low) + 0.05);
};

test('text has a contrast of at least 4.5 on every background', () => {
  const backgrounds = [
    rgb(color.ground),
    rgb(color.dark),
    rgb(color.raise),
    mix(color.dark, color.ground, 0.55),
  ];
  for (const text of [color.ink, color.light, color.mute, color.accent, color.trouble])
    for (const background of backgrounds) expect(contrast(rgb(text), background)).toBeGreaterThanOrEqual(4.5);
  for (const accent of [rgb(color.accent), mix(color.accent, color.ground, 0.88)])
    expect(contrast(rgb(color.on), accent)).toBeGreaterThanOrEqual(4.5);
});

test('the palette matches the design', () => {
  expect([color.accent, color.light]).toEqual(['#f2c98c', '#adcfcb']);
});

test.each([
  ['4', true],
  ['4.50', true],
  ['.5', true],
  ['0', false],
  ['', false],
  ['-3', false],
  ['1e9', false],
  ['4,50', false],
  ['Infinity', false],
])('amount %s', (text, valid) => {
  expect(amount.safeParse(text).success).toBe(valid);
});

test('times are written the way people say them', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  expect(ago('2026-12-28T11:59:40Z', now)).toBe('just now');
  expect(ago('2026-12-28T11:59:00Z', now)).toBe('1 minute ago');
  expect(ago('2026-12-28T09:00:00Z', now)).toBe('3 hours ago');
  expect(ago('2026-12-26T09:00:00Z', now)).toBe('2 days ago');
});

test('a month is a name, whether the server sends a date or a name', () => {
  expect([monthName('2026-12'), monthName('December')]).toEqual(['December', 'December']);
});

test('files that share a name also show their folder', () => {
  expect(shortNames(['a/index.ts', 'b/index.ts', 'b/x.ts'])).toEqual(['a/index.ts', 'b/index.ts', 'x.ts']);
});
