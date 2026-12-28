import type { RepositoryStatus } from 'shared/api';
import { color } from '../lib/palette.ts';
import { Hidden } from './Hidden.tsx';

const names: Record<RepositoryStatus, string> = {
  ready: 'Mapped',
  building: 'Building',
  stale: 'Code changed since the last map',
  stopped: 'Build stopped',
  failed: 'Last build failed',
};

type Props = { status: RepositoryStatus; silent?: boolean };

export function StatusIcon({ status, silent = false }: Props) {
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 16 16" style={{ flex: 'none', width: '1em', height: '1em' }}>
        {status === 'ready' && <circle cx="8" cy="8" r="4" fill={color.light} />}
        {status === 'failed' && <path d="M8 2.5 14 13.5H2Z" fill={color.trouble} />}
        {status !== 'ready' && status !== 'failed' && (
          <circle cx="8" cy="8" r="5" fill="none" stroke={color.accent} strokeWidth="2" />
        )}
        {status === 'building' && <path d="M8 3a5 5 0 0 1 0 10Z" fill={color.accent} />}
      </svg>
      {!silent && <Hidden>{names[status]}</Hidden>}
    </>
  );
}
