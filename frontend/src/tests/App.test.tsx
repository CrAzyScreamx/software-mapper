import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { App } from '../App.tsx';
import { calls, click, open, serve, type } from '../fake/testApp.tsx';
import { sure } from '../lib/sure.ts';

beforeEach(() => calls.mockClear());
afterEach(() => {
  window.history.replaceState(null, '', '/');
  sessionStorage.clear();
});

test('first-time setup checks the code, then posts the manifest to GitHub', async () => {
  serve('setup');
  const { unmount } = render(<App />);
  await click('button', 'Continue');
  await screen.findByText('Enter the code first.');
  type('Setup code', 'wrong');
  await click('button', 'Continue');
  await screen.findByText('That code is wrong. Copy it again from the server log.');
  type('Setup code', 'example-code');
  await click('button', 'Continue');
  const form = sure((await screen.findByRole('button', { name: 'Create on GitHub' })).closest('form'));
  expect(form.method).toBe('post');
  expect(form.action).toBe('https://github.com/settings/apps/new?state=example');
  expect([...new FormData(form)]).toEqual([['manifest', '{"name":"Software Mapper"}']]);

  // The code works once, so a reload must not ask for it again. After a failure a new code is needed.
  unmount();
  const second = render(<App />);
  await screen.findByRole('button', { name: 'Create on GitHub' });
  second.unmount();
  window.history.replaceState(null, '', '/?error=setupEnded');
  render(<App />);
  await screen.findByRole('textbox', { name: 'Setup code' });
});

test('sign-in explains a failure from GitHub’s side, and never shows words from the address', async () => {
  window.history.replaceState(null, '', '/?error=Get%20a%20new%20setup%20at%20evil.example');
  serve('signedOut');
  const { unmount } = render(<App />);
  await screen.findByRole('link', { name: 'Continue with GitHub' });
  expect(screen.queryByText(/evil/)).toBeNull();
  unmount();
  window.history.replaceState(null, '', '/?error=notOwner');
  render(<App />);
  expect((await screen.findByRole('link', { name: 'Continue with GitHub' })).getAttribute('href')).toBe(
    '/api/auth/login',
  );
  screen.getByText('This GitHub account is not the owner of this server.');
});

test('the map selects a component, opens only its files and answers a question', async () => {
  const router = open('/repositories/market?component=cart');
  const panel = await screen.findByRole('complementary', { name: 'Selected part' });
  await within(panel).findByText('web/src/cart/store.ts:32');
  await click('button', /^Sessions/);
  await within(panel).findByText('api/sessions/refresh.py:41');
  await click('button', 'Files');
  const files = await screen.findByRole('group', { name: 'Files of Sessions' });
  expect(
    within(files)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toEqual([
    'CartStorefront',
    'OrdersAPI',
    'CheckoutStorefront',
    'refresh.py380 lines',
    'login.py640 lines',
    'models.py400 lines',
    'DatabaseShared data',
  ]);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'refund a card' } });
  await waitFor(() => {
    expect(router.state.location.search).toContain('component=payments');
  });
  expect(router.state.location.search).toContain(encodeURIComponent('payments/refund.py'));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'something else entirely' } });
  await screen.findByText('No component matches that yet.');
});

test('repository text is never read as HTML', async () => {
  open('/repositories/pricing/components/views');
  await screen.findByText(/<img src=x onerror=/);
  expect(document.querySelector('main img, main script')).toBeNull();
});

test('an edit is saved, guards against leaving, and can be given back to Claude', async () => {
  const router = open('/repositories/market/components/payments');
  await click('button', 'Edit');
  type('Explanation', '  ');
  await click('button', 'Save');
  await screen.findByText('Write an explanation, or cancel.');
  type('Explanation', 'My text.');
  await click('link', 'Settings');
  await screen.findByRole('alertdialog');
  await click('button', 'Keep editing');
  expect(router.state.location.pathname).toBe('/repositories/market/components/payments');
  await click('button', 'Save');
  await screen.findByText('Edited by you');
  expect(calls).toHaveBeenLastCalledWith(
    'PUT /api/repositories/market/components/payments/explanation {"text":"My text.","version":"v1"}',
  );
  await click('button', 'Use Claude’s text');
  await click('button', 'Cancel');
  screen.getByText('My text.');
  await click('button', 'Use Claude’s text');
  await click('button', 'Replace my text');
  await screen.findByText('Written by Claude');
});

test('changed code offers both texts', async () => {
  open('/repositories/market/components/payments', 'edited');
  await screen.findByText('The code changed after your edit');
  await click('button', 'Keep my text');
  await waitFor(() => {
    expect(screen.queryByText('The code changed after your edit')).toBeNull();
  });
  screen.getByText(/Finance checks these records/);
});

test('a build starts with the chosen limit, stops and continues', async () => {
  const router = open('/new?repository=1');
  expect((await screen.findByLabelText<HTMLInputElement>('Spending limit ($)')).value).toBe('3.00');
  type('Spending limit ($)', '0');
  await screen.findByText('Enter an amount above 0.');
  type('Spending limit ($)', '0.49');
  await screen.findByText('Enter at least $0.50. A lower limit can stop the build before its first step.');
  await click('button', 'Build map');
  expect(router.state.location.pathname).toBe('/new');
  type('Spending limit ($)', '0.50');
  await waitFor(() => {
    expect(screen.queryByText(/Enter at least/)).toBeNull();
  });
  type('Spending limit ($)', '1');
  await screen.findByText(/This is below the estimate/);
  await click('button', 'Build map');
  await waitFor(() => {
    expect(router.state.location.pathname).toBe('/repositories/storefront/build');
  });
  expect(calls).toHaveBeenLastCalledWith('POST /api/repositories {"githubId":1,"limit":1}');
  await click('button', 'Stop build');
  await click('button', 'Continue build');
  await screen.findByRole('button', { name: 'Stop build' });
});

test('building is blocked until Claude is connected', async () => {
  open('/new?repository=1', 'disconnected');
  expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Build map' })).disabled).toBe(true);
});

test('lookups show the answer an agent got, and the questions without one', async () => {
  open('/repositories/market/lookups');
  await screen.findByRole('region', { name: 'Questions' });
  expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
  await click('button', /^How do we refund a card/);
  await screen.findByText('api/payments/refund.py:14');
  await click('button', 'Close');
  expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
  expect(document.activeElement?.textContent).toMatch(/^How do we refund a card/);
  await click('button', 'No answer');
  const questions = within(screen.getByRole('region', { name: 'Questions' })).getAllByRole('button');
  expect(questions).toHaveLength(1);
  fireEvent.click(sure(questions[0]));
  await screen.findByText(/The closest component is Sessions/);
  fireEvent.click(sure(questions[0]));
  expect(screen.queryByRole('region', { name: 'Answer' })).toBeNull();
});

test('the agent command appears once, and only replacing a token asks first', async () => {
  open('/settings#agents');
  await click('button', 'Create command');
  await screen.findByRole('region', { name: 'Command' });
  await click('link', 'Claude');
  expect(screen.queryByRole('region', { name: 'Command' })).toBeNull();
  await click('link', 'Agents');
  expect((await screen.findByRole('region', { name: 'Command' })).textContent).toContain('/mcp/market');
  expect(calls.mock.calls).toEqual([['POST /api/repositories/market/token']]);
  fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'pricing' } });
  expect(screen.queryByRole('region', { name: 'Command' })).toBeNull();
  await click('button', 'Replace token');
  expect(calls).toHaveBeenCalledTimes(1);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Replace token' }));
  expect((await screen.findByRole('region', { name: 'Command' })).textContent).toContain('/mcp/pricing');
});

test('a map is deleted only after a second click', async () => {
  open('/settings#github');
  await click('button', 'Delete map of pricing');
  expect(document.activeElement?.textContent).toBe('Cancel');
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete map' }));
  await screen.findByText('Deleted the map of pricing.');
  expect(calls.mock.calls).toEqual([['DELETE /api/repositories/pricing']]);
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: /pricing/ })).toBeNull();
  });
});

test('a new key is checked before it is sent and never stays in the form', async () => {
  open('/settings');
  await screen.findByLabelText('New API key');
  type('New API key', 'hello');
  fireEvent.submit(screen.getByLabelText('New API key'));
  await screen.findByText(/It should start with sk-ant-/);
  type('New API key', 'sk-ant-example-0000');
  fireEvent.submit(screen.getByLabelText('New API key'));
  await screen.findByText('In use: API key ending in 0000');
  expect(screen.getByLabelText<HTMLInputElement>('New API key').value).toBe('');
});

test('a server failure is explained and can be tried again', async () => {
  open('/settings', 'broken');
  await screen.findByText('The database can’t be reached.');
  serve('normal');
  await click('button', 'Try again');
  await screen.findByLabelText('New API key');
});

test('without repositories the first page offers to map one', async () => {
  const router = open('/', 'empty');
  await screen.findByText('No repositories to map');
  expect(router.state.location.pathname).toBe('/new');
});
