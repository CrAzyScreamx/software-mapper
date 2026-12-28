import { useEffect, useRef, useState } from 'react';
import { messageOf } from '../lib/api.ts';

/** Runs one change at a time and keeps its error for the page to show. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const used = useRef<Element | null>(null);
  useEffect(() => {
    // The browser takes focus from a button while it is off.
    if (busy) return;
    if (used.current instanceof HTMLElement && document.activeElement === document.body) used.current.focus();
    used.current = null;
  }, [busy]);
  const run = (work: () => Promise<void>) => {
    if (busy) return;
    used.current = document.activeElement;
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
