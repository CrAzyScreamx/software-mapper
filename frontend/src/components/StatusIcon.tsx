import type { RepositoryStatus } from 'shared/api';
import { color } from '../lib/palette.ts';

/** Always beside words that say the same, and in their color. `waiting` is a step that has not begun. */
export const StatusIcon = ({ status }: { status: RepositoryStatus | 'waiting' }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    style={{ flex: 'none', width: '1rem', height: '1rem' }}
  >
    {status === 'ready' && <path d="M3 8.5 6.2 11.7 13 4.8" />}
    {status === 'failed' && (
      <>
        <path d="M8 1.5 15 14H1Z" fill="currentColor" stroke="none" />
        <path d="M8 6v4M8 11.2v1.4" stroke={color.ground} strokeWidth="1.6" />
      </>
    )}
    {status !== 'ready' && status !== 'failed' && <circle cx="8" cy="8" r="5.5" />}
    {status === 'building' && <path d="M8 2.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" stroke="none" />}
    {(status === 'stale' || status === 'stopped') && <path d="M8 5v3.4l2 1.4" strokeWidth="1.6" />}
  </svg>
);
