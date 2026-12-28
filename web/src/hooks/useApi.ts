import { useCallback, useEffect, useState } from 'react';
import { api, messageOf } from '../lib/api.ts';

type Answer<T> = { path: string | null; data?: T | undefined; error?: string | undefined };

/**
 * Reads one address. `poll` gives the wait before the next read, or null to stop reading.
 * When `version` changes it reads again, and shows the old answer until the new one is there.
 */
export function useApi<T>(path: string | null, poll?: (data: T) => number | null, version?: string | null) {
  const [answer, setAnswer] = useState<Answer<T>>({ path: null });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => {
    setRound((n) => n + 1);
  }, []);
  const setData = useCallback(
    (data: T) => {
      setAnswer({ path, data });
    },
    [path],
  );

  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    api.get<T>(path, abort.signal).then(
      (data) => {
        if (!abort.signal.aborted) setAnswer({ path, data });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        setAnswer((old) => ({
          path,
          data: old.path === path ? old.data : undefined,
          error: messageOf(error),
        }));
      },
    );
    return () => {
      abort.abort();
    };
  }, [path, round, version]);

  const current: Answer<T> = answer.path === path ? answer : { path };
  const wait = poll && current.data !== undefined ? poll(current.data) : null;
  useEffect(() => {
    if (wait === null) return;
    const timer = setTimeout(reload, wait);
    return () => {
      clearTimeout(timer);
    };
  }, [answer, wait, reload]);

  return { data: current.data, error: current.error, reload, setData };
}
