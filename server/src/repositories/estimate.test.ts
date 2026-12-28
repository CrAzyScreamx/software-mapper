import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { testDb } from '../db/testing.ts';
import { writeFiles } from '../facts/samples/write.ts';
import { copyRepository, type Copy } from '../github/copy.ts';
import { connectFakeApp, createFakeGitHub } from '../github/fake.ts';
import { estimateBuild } from '../maps/estimate.ts';
import { readEstimate } from './estimate.ts';

vi.mock('../github/copy.ts');
vi.mock('../maps/estimate.ts');

const db = await testDb();
const code = await writeFiles({ 'index.ts': '1' });
const github = await createFakeGitHub({ 'ada/shop': code, 'ada/booking': code });
afterAll(github.close);
await connectFakeApp(db);
const [SHOP, BOOKING] = [1, 2];

let days = 0;
/** Copies under way. Each ends when the test says so. */
let copies: { name: string; end: (commit?: string, error?: Error) => void }[] = [];
// Each test starts a day later, so the results of the one before are too old.
beforeEach(() => {
  copies = [];
  vi.mocked(copyRepository).mockReset();
  vi.mocked(copyRepository).mockImplementation(async (_db, known, _signal, use) => {
    const commit = await new Promise<string>((done, reject) => {
      copies.push({
        name: known.name,
        end: (at = 'a'.repeat(40), error) => {
          if (error === undefined) done(at);
          else reject(error);
        },
      });
    });
    return use({ dir: '/copy', commit, repository: { name: known.name } } as Copy);
  });
  vi.mocked(estimateBuild).mockResolvedValue({ lines: 1, cost: 0.5, folders: [] });
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ++days * 24 * 60 * 60_000 });
});
afterEach(() => vi.useRealTimers());

const ask = (githubId: number) => readEstimate(db, githubId);
const copying = (count: number) =>
  vi.waitFor(() => {
    expect(copies).toHaveLength(count);
  });
const isReady = (githubId: number) =>
  vi.waitFor(async () => {
    expect(await ask(githubId)).toMatchObject({ state: 'ready', estimate: { githubId, cost: 0.5 } });
  });
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

test('answers while it counts, and counts one repository at a time, each only once', async () => {
  expect(await Promise.all([ask(SHOP), ask(SHOP), ask(BOOKING)])).toEqual(
    Array(3).fill({ state: 'counting' }),
  );
  await copying(1);
  expect(await ask(SHOP)).toEqual({ state: 'counting' });
  const first = copies[0]?.name === 'ada/shop' ? SHOP : BOOKING;
  copies[0]?.end();
  await isReady(first);
  await copying(2);
  expect(await ask(first === SHOP ? BOOKING : SHOP)).toEqual({ state: 'counting' });
  copies[1]?.end();
  await isReady(SHOP);
  await isReady(BOOKING);
  expect(copies.map((one) => one.name).sort()).toEqual(['ada/booking', 'ada/shop']);
});

test('keeps the result for an hour, until there is new code', async () => {
  await ask(SHOP);
  await copying(1);
  copies[0]?.end(github.commit('a.ts', 'a'));
  await isReady(SHOP);
  later(30);
  await isReady(SHOP);
  expect(copies).toHaveLength(1);

  const next = github.commit('b.ts', 'b');
  expect(await ask(SHOP)).toEqual({ state: 'counting' });
  await copying(2);
  copies[1]?.end(next);
  await isReady(SHOP);
  later(61);
  expect(await ask(SHOP)).toEqual({ state: 'counting' });
  await copying(3);
  copies[2]?.end(next);
  await isReady(SHOP);
});

test('a failure that nobody asked about in time does not greet the owner later', async () => {
  await ask(SHOP);
  await copying(1);
  copies[0]?.end('', new Error('no luck'));
  await vi.waitFor(() => {
    expect(vi.mocked(copyRepository).mock.settledResults[0]?.type).toBe('rejected');
  });
  later(30);
  expect(await ask(SHOP)).toEqual({ state: 'counting' });
  await copying(2);
  copies[1]?.end();
  await isReady(SHOP);
});

test('tells a failure once, then counts again, and the next one in line still gets its turn', async () => {
  await ask(SHOP);
  await copying(1);
  copies[0]?.end('', new Error('no luck'));
  await vi.waitFor(async () => {
    await expect(ask(SHOP)).rejects.toThrow('no luck');
  });
  expect(await ask(SHOP)).toEqual({ state: 'counting' });
  await copying(2);
  copies[1]?.end();
  await isReady(SHOP);
});
