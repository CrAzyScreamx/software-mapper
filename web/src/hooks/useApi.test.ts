import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useApi } from './useApi.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a new version is read again, and the old answer stays until it is there', async () => {
  let reads = 0;
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(++reads)));
  const seen: (number | undefined)[] = [];
  const { rerender, result } = renderHook(
    ({ version }) => {
      const { data } = useApi<number>('/count', undefined, version);
      seen.push(data);
      return data;
    },
    { initialProps: { version: 'a' } },
  );
  await waitFor(() => {
    expect(result.current).toBe(1);
  });
  rerender({ version: 'b' });
  await waitFor(() => {
    expect(result.current).toBe(2);
  });
  expect(seen.slice(seen.indexOf(1))).not.toContain(undefined);
});

test('a late change stays with its own address, and drops a read that began before it', async () => {
  const answers: Record<string, (value: string) => void> = {};
  vi.stubGlobal(
    'fetch',
    (address: string) =>
      new Promise((done) => {
        answers[address] = (value) => {
          done(Response.json(value));
        };
      }),
  );
  const answer = (path: string, value: string) => {
    act(() => answers[`/api${path}`]?.(value));
  };
  const { result, rerender } = renderHook(({ path }) => useApi<string>(path), {
    initialProps: { path: '/a' },
  });
  answer('/a', 'a');
  await waitFor(() => {
    expect(result.current.data).toBe('a');
  });

  act(() => {
    result.current.reload();
  });
  const old = answers['/api/a'];
  act(() => {
    result.current.setData(() => 'changed');
  });
  expect(result.current.data).toBe('changed');
  // It is read again instead.
  expect(answers['/api/a']).not.toBe(old);
  await act(async () => {
    old?.('old');
    await new Promise((done) => setTimeout(done, 20));
  });
  expect(result.current.data).toBe('changed');

  const { setData } = result.current;
  rerender({ path: '/b' });
  answer('/b', 'b');
  await waitFor(() => {
    expect(result.current.data).toBe('b');
  });
  act(() => {
    setData(() => 'late');
  });
  expect(result.current.data).toBe('b');
});
