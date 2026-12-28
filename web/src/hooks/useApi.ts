import { useCallback, useEffect, useRef, useState } from 'react';
import { api, messageOf } from '../lib/api.ts';

type Answer<T> = { path: string | null; data?: T | undefined; error?: string | undefined };

/**
 * Reads one address. `poll` gives the wait before the next read, or null to stop reading. `error` is that of the last read.
 * When `version` changes it reads again, and shows the old answer until the new one is there.
 * `setData` changes the answer of the address it was made for, never that of a page opened since.
 */
export function useApi<T>(
  path: string | null,
  poll?: (data: T, error?: string) => number | null,
  version?: string,
) {
  const [answer, setAnswer] = useState<Answer<T>>({ path: null });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => {
    setRound((n) => n + 1);
  }, []);
  const reading = useRef<{ path: string; abort: AbortController } | null>(null);
  const setData = useCallback(
    (change: (old: T) => T) => {
      setAnswer((old) =>
        old.path === path && old.data !== undefined ? { path, data: change(old.data) } : old,
      );
      // A read that began before this change would bring the old state back.
      if (reading.current?.path !== path) return;
      reading.current.abort.abort();
      reload();
    },
    [path, reload],
  );

  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    const read = { path, abort };
    reading.current = read;
    const end = () => {
      if (reading.current === read) reading.current = null;
    };
    api.get<T>(path, abort.signal).then(
      (data) => {
        if (abort.signal.aborted) return;
        end();
        setAnswer({ path, data });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        end();
        setAnswer((old) => ({
          path,
          data: old.path === path ? old.data : undefined,
          error: messageOf(error),
        }));
      },
    );
    return () => {
      abort.abort();
      end();
    };
  }, [path, round, version]);

  const current: Answer<T> = answer.path === path ? answer : { path };
  const wait = poll && current.data !== undefined ? poll(current.data, current.error) : null;
  useEffect(() => {
    if (wait === null) return;
    const timer = setTimeout(reload, wait);
    return () => {
      clearTimeout(timer);
    };
  }, [answer, wait, reload]);

  return { data: current.data, error: current.error, reload, setData };
}
