import { renderHook, waitFor } from '@testing-library/react';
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
