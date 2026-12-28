/** One pinned model, so its price is known before a call. */
export const MODEL = 'claude-sonnet-5-6';

/** US dollars per token. The runner turns caching off, which would double the price of input. */
const INPUT = 2 / 1e6;
const OUTPUT = 10 / 1e6;

/** What Claude Code adds around our own text: about 1,100 tokens. */
const OVERHEAD_TOKENS = 1100;

/** Measured on real calls: code runs at about 3 characters a token. Never seen below 2. */
const tokensAtMost = (text: string): number => Math.ceil(Buffer.byteLength(text) / 2) + 2 * OVERHEAD_TOKENS;
const tokensAbout = (characters: number): number => characters / 3 + OVERHEAD_TOKENS;

const requestAtMost = (text: string, maxOutput: number): number =>
  (tokensAtMost(text) + maxOutput) * INPUT + maxOutput * OUTPUT;

/**
 * What to give `--max-budget-usd`, and the highest price the whole call can reach. Claude Code normally makes one
 * request, but asks again when an answer was cut off. It checks the budget in between, so it can start one more
 * just below it. A lower budget would throw away good answers: passing it turns them into an error.
 */
export function priceLimits(text: string, maxOutput: number): { budget: number; highest: number } {
  const budget = requestAtMost(text, maxOutput);
  return { budget, highest: 2 * budget };
}

/** The lowest limit of a build, in dollars. More than any step can cost, so Continue always gets further. */
export const LEAST_LIMIT = 0.5;

export const usualPrice = (characters: number, outputTokens: number): number =>
  tokensAbout(characters) * INPUT + outputTokens * OUTPUT;
