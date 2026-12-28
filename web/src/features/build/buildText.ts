import type { Build, RepositoryStatus } from 'shared/api';
import { count, money, weekly } from '../../lib/format.ts';

export const isRunning = ({ state }: Build) =>
  state === 'queued' || state === 'reading' || state === 'grouping' || state === 'explaining';

const running = {
  queued: 'Waiting to start',
  reading: 'Reading the code',
  grouping: 'Grouping',
  explaining: 'Building',
};

type Text = { icon: RepositoryStatus; title: string; detail: string };

export const lostText = (status: RepositoryStatus): Text => ({
  icon: status,
  title: status === 'failed' ? 'The last update failed' : 'The last update stopped',
  detail: 'The map is from before it',
});

export function buildText(build: Build): Text {
  const { state, spent, limit, minutesLeft, weeklyUse, misreadFiles } = build;
  const percent = Math.floor(build.percent);
  const misread = misreadFiles ? `, ${count(misreadFiles, 'file')} could be read only partly` : '';
  const saved = build.map.components.length > 0 ? 'The finished part is saved' : '';
  if (state === 'done') return { icon: 'ready', title: 'Mapped', detail: `${money(spent)} spent${misread}` };
  if (state === 'stopped') return { icon: 'stopped', title: `Stopped at ${percent}%`, detail: saved };
  if (state === 'limit')
    return {
      icon: 'stopped',
      title: `Stopped at the limit, ${percent}%`,
      detail: `${money(spent)} of ${money(limit)} spent${saved && `. ${saved}`}`,
    };
  if (state === 'failed') return { icon: 'failed', title: `Failed at ${percent}%`, detail: saved };
  // Before an update has its turn, the amounts are still those of the build before it.
  if (state === 'queued' && !percent) return { icon: 'building', title: running.queued, detail: '' };
  const left = minutesLeft === null ? '' : `, about ${Math.max(1, Math.ceil(minutesLeft))} min left`;
  const week = weeklyUse === null ? '' : `, ${weekly(weeklyUse)}`;
  return {
    icon: 'building',
    title: `${running[state]}, ${percent}%`,
    detail: `${money(spent)} spent${left}${week}${misread}`,
  };
}
