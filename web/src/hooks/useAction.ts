import { useState } from 'react';
import { messageOf } from '../lib/api.ts';

/** Runs one change at a time and keeps its error for the page to show. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    void work()
      .catch((failure: unknown) => {
        setError(messageOf(failure));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const clear = () => {
    setError('');
  };
  return { busy, error, run, clear };
}
