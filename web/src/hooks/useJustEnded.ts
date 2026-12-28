import { useEffect, useState } from 'react';
import type { RepositoryStatus } from 'shared/api';

/** The longest that one call to Claude may take. */
const LAST_CALL = 5 * 60_000;

/**
 * Parts that are being explained when a build stops are still finished, so pages read on for a while.
 * Not for good: after a crash, parts can keep that state.
 */
export function useJustEnded(status: RepositoryStatus | undefined) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (status === 'building' || status === 'stale') return;
    const timer = setTimeout(() => {
      setOver(true);
    }, LAST_CALL);
    return () => {
      clearTimeout(timer);
      setOver(false);
    };
  }, [status]);
  return !over;
}
