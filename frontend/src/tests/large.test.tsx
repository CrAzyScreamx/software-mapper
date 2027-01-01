import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Build, CodeMap, ComponentDetail, EstimateAnswer, Settings } from 'shared/api';
import { afterEach, expect, test, vi } from 'vitest';
import type { Reply } from '../fake/api.ts';
import { click, open } from '../fake/testApp.tsx';
import { sure } from '../lib/sure.ts';

/** Large repositories, long waits and limits. In the fake, "Core models" has more than 45 files. */
const LARGE = 'core-models';
const change = <T,>(reply: Reply, edit: (body: T) => T): Reply => ({
  ...reply,
  body: edit(structuredClone(reply.body) as T),
});
const build = (edit: Partial<Build>) => (method: string, path: string, reply: Reply) =>
  method === 'GET' && path.endsWith('/build') ? change<Build>(reply, (old) => ({ ...old, ...edit })) : reply;
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('searchbox', { name: label }), { target: { value } });
/** In steps, because the page sets its next timer only after it was drawn. */
const pass = async (seconds: number, step = 1) => {
  for (let i = 0; i < seconds; i += step) await act(() => vi.advanceTimersByTimeAsync(step * 1_000));
};
afterEach(() => {
  vi.useRealTimers();
});

test('a large component shows its first files, then more, and any file by its path', async () => {
  let total = 0;
  open(`/repositories/pricing/components/${LARGE}`, 'normal', (_, path, reply) => {
    if (path.endsWith(LARGE)) total = (reply.body as ComponentDetail).fileCount;
    return reply;
  });
  const files = () => within(screen.getByRole('main')).getAllByRole('button', { name: /\d lines$/ });
  const code = () => screen.getAllByRole('region', { name: /^Source code/ });
  const more = await screen.findByRole('button', { name: /^Show more of the/ });
  expect(total).toBeGreaterThan(45);
  expect(files()).toHaveLength(20);
  expect(code()).toHaveLength(1);
  fireEvent.click(sure(files()[1]));
  expect(code()).toHaveLength(2);
  fireEvent.click(sure(files()[0]));
  expect(code()).toHaveLength(1);
  screen.getByText(new RegExp(`lines in ${total} files`));
  fireEvent.click(more);
  await waitFor(() => {
    expect(files()).toHaveLength(25);
  });
  expect(document.activeElement).toBe(files()[20]);
  await click('button', 'Show more files');
  await waitFor(() => {
    expect(files().length).toBeGreaterThan(25);
  });
  expect(new Set(files().map((file) => file.title)).size).toBe(files().length);

  type('Filter files by path', `${LARGE}-40`);
  await waitFor(() => {
    expect(files()).toHaveLength(1);
  });
  type('Filter files by path', 'nowhere');
  await screen.findByText('No path contains “nowhere”.');
});

test('the Files level finds a file beyond the first ones, and the panel explains it', async () => {
  open(`/repositories/pricing?level=files&component=${LARGE}`);
  const group = await screen.findByRole('group', { name: 'Files of Core models' });
  const files = () => within(group).getAllByRole('button', { name: /\d lines$/ });
  expect(files()).toHaveLength(20);
  type('Filter files by path', `${LARGE}-40`);
  expect(files()).toHaveLength(1);
  fireEvent.click(sure(files()[0]));
  const panel = screen.getByRole('complementary', { name: 'Selected part' });
  await within(panel).findByText('Supports the main file.');
  within(panel).getByRole('region', { name: /^Source code of/ });
  type('Filter files by path', '');
  expect(files()).toHaveLength(21);
  await click('button', /^Show more of/);
  expect(files().length).toBeGreaterThan(45);
});

test('counting the code is asked for again until it is ready, but not after a failure', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let asked = 0;
  let fails = true;
  open('/new?repository=1', 'normal', (_, path, reply) => {
    if (!path.endsWith('/estimate')) return reply;
    asked += 1;
    if (asked === 2 && fails) return { status: 502, body: { error: 'GitHub is down.' } };
    const counting: EstimateAnswer = { state: 'counting' };
    return asked < 5 ? { status: 200, body: counting } : reply;
  });
  await screen.findByText(/Large repositories take a few minutes/);
  await pass(3);
  await screen.findByText('GitHub is down.');
  await pass(20);
  expect(asked).toBe(2);
  fails = false;
  await click('button', 'Try again');
  await screen.findByText(/Large repositories take a few minutes/);
  await pass(6);
  await screen.findByLabelText('Spending limit ($)');
});

test.each([
  [19, true],
  [17, false],
])('with %s of 20 dollars spent, the month is too short for the build: %s', async (spent, warns) => {
  open('/new?repository=1', 'normal', (_, path, reply) =>
    path === '/api/settings'
      ? change<Settings>(reply, (old) => ({ ...old, spending: { ...old.spending, spent } }))
      : reply,
  );
  await screen.findByLabelText('Spending limit ($)');
  expect(screen.queryByText(/\$1\.00 is left of this month’s limit of \$20\.00/) !== null).toBe(warns);
  expect(screen.queryByRole('link', { name: 'Change the monthly limit' }) !== null).toBe(warns);
});

test('at its own limit a build says what Continue adds, at the monthly limit it leads to Settings', async () => {
  let continueAdds = 4;
  const router = open('/repositories/docs-site/build', 'limit', (method, path, reply) =>
    build({ continueAdds, error: 'A limit was reached.' })(method, path, reply),
  );
  await screen.findByRole('button', { name: 'Continue, up to $4.00 more' });
  expect(screen.queryByRole('link', { name: 'Open Settings' })).toBeNull();
  continueAdds = 0;
  await act(() => router.navigate('/settings'));
  await act(() => router.navigate('/repositories/docs-site/build'));
  await screen.findByRole('link', { name: 'Open Settings' });
  screen.getByRole('button', { name: 'Continue build' });
});

const nothing: Build['map'] = { systems: [], components: [], links: [] };
test.each([
  [
    { state: 'indexing', percent: 90, minutesLeft: 12 },
    /^Preparing search.*About 12 minutes/,
    'Prepare search',
  ],
  [
    { state: 'queued', percent: 0, waitingFor: 'ada/sentry' },
    /^Waiting for ada\/sentry to finishYou can/,
    null,
  ],
  [{ state: 'done', leftOutFiles: 3 }, /^Mapped.*3 files left out/, null],
  [{ state: 'stopped', spent: 1.5 }, /^Build stopped.*\$1\.50 of/, 'Explain the parts'],
  [
    { state: 'failed', percent: 5, map: nothing },
    /^Build failed.*No part was finished/,
    'Copy and read the code',
  ],
] satisfies [Partial<Build>, RegExp, string | null][])(
  'the build page explains %o',
  async (edit, text, step) => {
    open('/repositories/docs-site/build', 'normal', build(edit));
    const panel = await screen.findByRole('complementary', { name: 'Build' });
    expect(panel.textContent).toMatch(text);
    const now = panel.querySelector('[aria-current="step"]');
    expect(now?.children[1]?.textContent ?? null).toBe(step);
    const running = edit.state === 'indexing' || edit.state === 'queued';
    expect(screen.queryByRole('button', { name: 'Stop build' }) !== null).toBe(running);
  },
);

test.each([
  ['/repositories/docs-site/build', '/build'],
  ['/repositories/market?component=cart', '/map'],
])(
  '%s stops reading when a part stays busy after a crash',
  async (address, read) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let reads = 0;
    open(address, 'stopped', (_, path, reply) => {
      if (path === '/api/repositories')
        return change<{ id: string; status: string }[]>(reply, (all) =>
          all.map((one) => (one.id === 'docs-site' ? { ...one, status: 'stopped' } : one)),
        );
      if (!path.endsWith(read)) return reply;
      reads += 1;
      const busy = <M extends Build['map']>(map: M): M => ({
        ...map,
        components: map.components.map((one) => ({ ...one, state: 'explaining' as const })),
      });
      return read === '/map'
        ? change<CodeMap>(reply, busy)
        : change<Build>(reply, (old) => ({ ...old, map: busy(old.map) }));
    });
    await screen.findAllByText('Explaining');
    await pass(10);
    expect(reads).toBeGreaterThan(2);
    await pass(5 * 60, 5);
    const before = reads;
    await pass(60, 5);
    expect(reads).toBe(before);
  },
  20_000,
);

test('the panel names at most ten outside packages, so its buttons stay near', async () => {
  open('/repositories/market?component=cart', 'normal', (_, path, reply) =>
    path.endsWith('/components/cart')
      ? change<ComponentDetail>(reply, (old) => ({
          ...old,
          outside: Array.from({ length: 60 }, (_, i) => `package${i}`),
        }))
      : reply,
  );
  await screen.findByText(/package9 and 50 more/);
  expect(screen.queryByText(/package10/)).toBeNull();
});

test.each(['systems', 'components', 'files'])(
  'on %s, a link after the chosen box leads to the panel',
  async (level) => {
    open(`/repositories/market?component=cart&level=${level}`);
    const link = await screen.findByRole('link', { name: 'Go to details' });
    expect(link.previousElementSibling?.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(link);
    expect(document.activeElement?.tagName).toBe('H2');
    await click('link', 'Skip to content');
    expect(document.activeElement?.tagName).toBe('MAIN');
  },
);

test('the build page doesn’t take focus when it opens', async () => {
  open('/repositories/market/build');
  await screen.findByRole('link', { name: 'Open map' });
  expect(document.activeElement).toBe(document.body);
});

test('after a filter is cleared, focus stays in the filter', async () => {
  open(`/repositories/pricing/components/${LARGE}`);
  await click('button', /^Show more of the/);
  await screen.findByRole('button', { name: new RegExp(`^${LARGE}-20.ts`) });
  screen.getByRole('searchbox', { name: 'Filter files by path' }).focus();
  type('Filter files by path', 'nowhere');
  await screen.findByText('No path contains “nowhere”.');
  type('Filter files by path', '');
  await screen.findByRole('button', { name: new RegExp(`^${LARGE}-0.ts`) });
  await act(() => new Promise((done) => setTimeout(done, 100)));
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Filter files by path' }));
});

test('a question never takes focus from its box, also when it leads back to an opened component', async () => {
  open('/repositories/market?level=files&component=payments');
  await click('button', /^Checkout/);
  await screen.findByRole('group', { name: 'Files of Checkout' });
  const box = 'Ask what an agent would ask';
  screen.getByRole('searchbox', { name: box }).focus();
  for (const [question, name] of [
    ['catalog', 'Catalog'],
    ['checkout', 'Checkout'],
  ] as const) {
    type(box, question);
    await screen.findByRole('group', { name: `Files of ${name}` });
  }
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: box }));
});

test('a build that tries again by itself doesn’t ask the owner to do it', async () => {
  const error = 'GitHub could not be reached. Try again in a moment.';
  open('/repositories/docs-site/build', 'normal', build({ state: 'queued', error }));
  await screen.findByText('GitHub could not be reached. Trying again.');
});
