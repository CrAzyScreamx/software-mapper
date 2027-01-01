import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type {
  Build,
  CodeMap,
  ComponentDetail,
  EstimateAnswer,
  Lookup,
  Repository,
  Settings,
} from 'shared/api';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { Reply } from '../fake/api.ts';
import { calls, click, open, serve, type } from '../fake/testApp.tsx';

const PAYMENTS = '/repositories/market/components/payments';
beforeEach(() => calls.mockClear());
afterEach(() => {
  vi.useRealTimers();
});

const change = <T,>(reply: Reply, edit: (body: T) => T): Reply => ({
  ...reply,
  body: edit(structuredClone(reply.body) as T),
});
/** Holds one answer back until the test lets it go. */
function gate() {
  let letGo: (reply: Reply) => void = () => undefined;
  const wait = new Promise<Reply>((done) => (letGo = done));
  const answer = (reply: Reply) =>
    act(async () => {
      letGo(reply);
      await wait;
    });
  return { wait, answer };
}
const saved = { text: 'Mine.', writtenBy: 'owner', codeChanged: false, suggestion: null, version: 'v1' };
const focused = () => document.activeElement?.textContent;

test('leaving while a save runs waits for it: a failure keeps the text, a success lets go', async () => {
  let save = gate();
  const router = open(PAYMENTS, 'normal', (method, _, reply) => (method === 'PUT' ? save.wait : reply));
  await click('button', 'Edit');
  type('Explanation', 'Mine.');
  await click('button', 'Save');
  await click('link', 'Settings');
  await screen.findByText('Your changes to this explanation are still being saved.');
  await save.answer({ status: 500, body: { error: 'No room.' } });
  await screen.findByText('Your changes to this explanation aren’t saved.');
  screen.getByText('No room.');
  expect(screen.getByLabelText<HTMLTextAreaElement>('Explanation').value).toBe('Mine.');
  await click('button', 'Keep editing');

  save = gate();
  await click('button', 'Save');
  await click('link', 'Settings');
  await save.answer({ status: 200, body: saved });
  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/settings');
  });
});

test('an edit is sent with the version it was written for', async () => {
  let version = 'v1';
  open(PAYMENTS, 'normal', (method, path, reply) => {
    if (path === '/api/repositories')
      return change<Repository[]>(reply, (all) =>
        all.map((one) => ({
          ...one,
          mappedAt: version === 'v1' ? '2026-12-28T11:00:00Z' : '2026-12-28T12:00:00Z',
        })),
      );
    return method === 'GET' && path.endsWith('/payments')
      ? change<ComponentDetail>(reply, (detail) => ({
          ...detail,
          name: `Payments ${version}`,
          explanation: { ...detail.explanation, version },
        }))
      : reply;
  });
  await click('button', 'Edit');
  version = 'v2';
  await screen.findByRole('heading', { name: 'Payments v2' }, { timeout: 5_000 });
  type('Explanation', 'Mine.');
  await click('button', 'Save');
  await screen.findByText('Edited by you');
  expect(calls).toHaveBeenLastCalledWith(expect.stringContaining('"version":"v1"'));
}, 10_000);

test('after the session ends the text stays, and signing in elsewhere is noticed', async () => {
  let signedIn = true;
  serve('normal', (_, path, reply) => {
    if (signedIn) return reply;
    return path === '/api/session'
      ? { status: 200, body: { state: 'signedOut' } }
      : { status: 401, body: { error: 'Sign in first.' } };
  });
  window.history.pushState(null, '', PAYMENTS);
  window.dispatchEvent(new PopStateEvent('popstate'));
  render(<App />);
  await click('button', 'Edit');
  type('Explanation', 'Mine.');
  signedIn = false;
  await click('button', 'Save');
  const again = await screen.findByRole('link', { name: 'Sign in' });
  expect(again.getAttribute('target')).toBe('_blank');
  expect(screen.getByLabelText<HTMLTextAreaElement>('Explanation').value).toBe('Mine.');
  signedIn = true;
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  // Signing out goes through the same question as leaving.
  await click('button', 'Sign out');
  await click('button', 'Keep editing');
  expect(calls).not.toHaveBeenCalledWith('POST /api/auth/signout');
  await click('button', 'Sign out');
  await click('button', 'Leave without saving');
  await screen.findByRole('link', { name: 'Continue with GitHub' });
}, 10_000);

test('a failed sign-out says so', async () => {
  open('/settings', 'normal', (_, path, reply) =>
    path === '/api/auth/signout' ? { status: 500, body: { error: 'The database can’t be reached.' } } : reply,
  );
  await click('button', 'Sign out');
  await screen.findByRole('heading', { name: 'You are still signed in' });
  screen.getByText('The database can’t be reached.');
});

test('a build error stays with its own repository', async () => {
  open('/repositories/docs-site/build', 'normal', (method, _, reply) =>
    method === 'POST' ? { status: 500, body: { error: 'Could not stop.' } } : reply,
  );
  await click('button', 'Stop build');
  await screen.findByText('Could not stop.');
  await click('link', /legacy-import/);
  await screen.findByRole('heading', { name: 'Build failed' });
  expect(screen.queryByText('Could not stop.')).toBeNull();
});

test('the repository can’t be switched while its token is made', async () => {
  const token = gate();
  open('/settings#agents', 'normal', (method, _, reply) => (method === 'POST' ? token.wait : reply));
  await click('button', 'Create command');
  expect(screen.getByLabelText<HTMLSelectElement>('Repository').disabled).toBe(true);
  await token.answer({ status: 200, body: { command: 'the command' } });
  await screen.findByText('the command');
  expect(screen.getByLabelText<HTMLSelectElement>('Repository').disabled).toBe(false);
});

test('an update can be opened from the map, and its failure is explained and continued', async () => {
  let status: Repository['status'] = 'stale';
  const router = open('/repositories/market', 'normal', (_, path, reply) =>
    path === '/api/repositories'
      ? change<Repository[]>(reply, (all) =>
          all.map((one) =>
            one.id === 'market'
              ? { ...one, status, error: status === 'failed' ? 'GitHub is down.' : null }
              : one,
          ),
        )
      : reply,
  );
  status = 'failed';
  await click('link', 'Show build');
  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/repositories/market/build');
  });
  await screen.findByText('The last update failed');
  screen.getByText('GitHub is down.');
  await click('button', 'Continue build');
  await screen.findByRole('button', { name: 'Stop build' });
});

test('a build that waits for its next try says why, and its finished parts open', async () => {
  open('/repositories/docs-site/build', 'normal', (method, path, reply) =>
    method === 'GET' && path.endsWith('/build')
      ? change<Build>(reply, (build) => ({
          ...build,
          state: 'queued',
          percent: 10,
          error: 'GitHub is down.',
          misreadFiles: 2,
        }))
      : reply,
  );
  await screen.findByRole('heading', { name: 'Waiting to start' });
  screen.getByText('10%');
  screen.getByText('GitHub is down. Trying again.');
  screen.getByText(/2 files could be read only partly/);
  screen.getByRole('button', { name: 'Stop build' });
  expect(screen.getByRole('link', { name: /^Cart/ }).getAttribute('href')).toBe(
    '/repositories/docs-site/components/cart',
  );
});

test('a repository without code can’t be built', async () => {
  open('/new?repository=1', 'normal', (_, path, reply) =>
    path.endsWith('/estimate')
      ? change<EstimateAnswer>(reply, (one) =>
          one.state === 'ready' ? { ...one, estimate: { ...one.estimate, lines: 0, folders: [] } } : one,
        )
      : reply,
  );
  expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Build map' })).disabled).toBe(true);
});

test('weekly Claude use shows before a build', async () => {
  open('/new?repository=1', 'subscription');
  await screen.findByText('42% of your weekly Claude use is gone');
});

test.each([
  [false, 'The code changed after your edit', 'Claude hasn’t explained the new code yet.'],
  [
    true,
    'The code of this component is gone',
    'Your text stays here. Agents are told that the code is gone.',
  ],
])('changed code is flagged before Claude explained it (gone: %s)', async (gone, title, text) => {
  open(PAYMENTS, 'edited', (method, path, reply) =>
    method === 'GET' && path.endsWith('/payments')
      ? change<ComponentDetail>(reply, (detail) => ({
          ...detail,
          files: gone ? [] : detail.files,
          fileCount: gone ? 0 : detail.fileCount,
          explanation: { ...detail.explanation, suggestion: null },
        }))
      : reply,
  );
  await screen.findByText(title);
  screen.getByText(text);
  expect(screen.queryByRole('button', { name: 'Keep my text' }) === null).toBe(gone);
  if (gone) return;
  await click('button', 'Keep my text');
  await waitFor(() => {
    expect(calls).toHaveBeenLastCalledWith(expect.stringContaining('/keep {"version":"v2"}'));
  });
});

test('an open map follows an update until its last part is explained', async () => {
  let state: 'explaining' | 'done' = 'explaining';
  open('/repositories/market?component=cart', 'normal', (_, path, reply) =>
    path.endsWith('/market/map')
      ? change<CodeMap>(reply, (map) => ({
          ...map,
          components: map.components.map((one) => (one.id === 'cart' ? { ...one, state } : one)),
        }))
      : reply,
  );
  const cart = await screen.findByRole('button', { name: /^Cart ?Explaining/ });
  expect(cart.getAttribute('aria-pressed')).toBe('true');
  state = 'done';
  await screen.findByRole('button', { name: /^Cart.* lines$/ });
});

test('the lookup being read stays open when a new one arrives, and a missing component has no links', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let extra: Lookup[] = [];
  open('/repositories/market/lookups', 'normal', (_, path, reply) => {
    if (path.endsWith('/lookups')) return change<Lookup[]>(reply, (all) => [...extra, ...all]);
    if (path.endsWith('/map'))
      return change<CodeMap>(reply, (map) => ({
        ...map,
        components: map.components.filter(({ id }) => id !== 'payments'),
      }));
    return reply;
  });
  await click('button', /^How do we refund a card/);
  const answer = await screen.findByRole('region', { name: 'Answer' });
  const question = within(answer).getByRole('heading').textContent;
  await within(answer).findByText('Payments is no longer on the map.');
  expect(within(answer).queryByRole('link', { name: /^(Open|Show on map)/ })).toBeNull();

  extra = [{ id: 'new', question: 'New?', askedAt: new Date().toISOString(), answer: null, closest: null }];
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  await screen.findByRole('button', { name: /^New/ });
  expect(within(screen.getByRole('region', { name: 'Answer' })).getByRole('heading').textContent).toBe(
    question,
  );
});

test('focus stays near when the used control disappears', async () => {
  open(PAYMENTS);
  await click('button', 'Edit');
  await click('button', 'Cancel');
  expect(focused()).toBe('Edit');
  await click('button', 'Edit');
  type('Explanation', 'Mine.');
  screen.getByRole('button', { name: 'Save' }).focus();
  await click('button', 'Save');
  await screen.findByText('Edited by you');
  expect(focused()).toBe('Edit');
});

test('focus follows into the files of a component, and to its panel', async () => {
  open('/repositories/market?component=cart');
  const show = await screen.findByRole('link', { name: 'Show files' });
  show.focus();
  fireEvent.click(show);
  await waitFor(() => {
    expect(document.activeElement?.tagName).toBe('H2');
  });
  const side = await screen.findByRole('button', { name: /^Orders/ });
  side.focus();
  fireEvent.click(side);
  await screen.findByRole('group', { name: 'Files of Orders' });
  expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true');
});

test('Escape gives focus back to Replace token', async () => {
  open('/settings?repository=pricing#agents');
  const replace = await screen.findByRole('button', { name: 'Replace token' });
  replace.focus();
  fireEvent.click(replace);
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
  expect(document.activeElement).toBe(replace);
});

test('settings offer organizations once the GitHub App is public', async () => {
  open('/settings#github');
  expect((await screen.findByRole('link', { name: 'Add side-project' })).getAttribute('href')).toBe(
    'https://github.com/apps/c',
  );
  screen.getByRole('link', { name: 'Ask to add open-tools' });
  screen.getByRole('link', { name: 'Add another organization' });
  expect(screen.queryByRole('link', { name: /add market-team/i })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Make public on GitHub' })).toBeNull();
});

test('settings ask for a public GitHub App before any organization can be added', async () => {
  const visibilityUrl = 'https://github.com/settings/apps/mapper/advanced';
  open('/settings#github', 'normal', (_, path, reply) =>
    path === '/api/settings'
      ? change<Settings>(reply, (old) => ({ ...old, github: { ...old.github, visibilityUrl } }))
      : reply,
  );
  const link = await screen.findByRole('link', { name: 'Make public on GitHub' });
  expect(link.getAttribute('href')).toBe(visibilityUrl);
  expect(screen.queryByRole('link', { name: 'Add side-project' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Add another organization' })).toBeNull();
});
