import type { Repository, RepositoryStatus } from 'shared/api';
import { ago } from './format.ts';
import { color } from './palette.ts';

export const statusColor: Record<RepositoryStatus, string> = {
  ready: color.light,
  building: color.accent,
  stale: color.ink,
  stopped: color.ink,
  failed: color.trouble,
};

export function statusText({ status, mappedAt, size }: Repository) {
  if (status === 'building') return size?.parts ? `Building, ${size.partsDone} of ${size.parts}` : 'Building';
  if (status === 'stale') return 'Code changed';
  if (status === 'stopped') return 'Build stopped';
  if (status === 'failed') return 'Build failed';
  return mappedAt ? `Mapped ${ago(mappedAt)}` : 'Mapped';
}
