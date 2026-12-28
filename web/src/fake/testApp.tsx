import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import { routes } from '../routes.tsx';
import { theme } from '../theme.ts';
import { createFakeApi, type Reply, type Scenario } from './api.ts';

export const calls = vi.fn<(call: string) => void>();

/** `change` can replace or hold back an answer. */
type Change = (method: string, path: string, reply: Reply) => Reply | Promise<Reply>;

export function serve(scenario: Scenario, change: Change = (_, __, reply) => reply) {
  const answer = createFakeApi(scenario);
  vi.stubGlobal('fetch', async (address: string, init: { method?: string; body?: string } = {}) => {
    const method = init.method ?? 'GET';
    if (method !== 'GET') calls(`${method} ${address} ${init.body ?? ''}`.trim());
    const sent = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    const { status, body } = await change(method, address, answer(method, address, sent));
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
}

export function open(path: string, scenario: Scenario = 'normal', change?: Change) {
  serve(scenario, change);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <ThemeProvider theme={theme}>
      <RouterProvider router={router} />
    </ThemeProvider>,
  );
  return router;
}

export const click = async (role: string, name: string | RegExp) =>
  fireEvent.click(await screen.findByRole(role, { name }));
export const type = (label: string, value: string) =>
  fireEvent.input(screen.getByLabelText(label), { target: { value } });
