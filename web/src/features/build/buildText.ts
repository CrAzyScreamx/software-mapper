import type { Build, RepositoryStatus } from 'shared/api';
import { money } from '../../lib/format.ts';

export const isRunning = ({ state }: Build) =>
  state === 'reading' || state === 'grouping' || state === 'explaining';

const running = { reading: 'Reading the code', grouping: 'Grouping', explaining: 'Building' };

type Text = { icon: RepositoryStatus; title: string; detail: string };

export function buildText(build: Build): Text {
  const { state, spent, limit, minutesLeft, weeklyUse } = build;
  const percent = Math.floor(build.percent);
  const saved = build.map.components.length > 0 ? 'The finished part is saved' : '';
  if (state === 'done') return { icon: 'ready', title: 'Mapped', detail: `${money(spent)} spent` };
  if (state === 'stopped') return { icon: 'stopped', title: `Stopped at ${percent}%`, detail: saved };
  if (state === 'limit')
    return {
      icon: 'stopped',
      title: `Stopped at the limit, ${percent}%`,
      detail: `${money(spent)} of ${money(limit)} spent${saved && `. ${saved}`}`,
    };
  if (state === 'failed') return { icon: 'failed', title: `Failed at ${percent}%`, detail: saved };
  const left = minutesLeft === null ? '' : `, about ${Math.max(1, Math.ceil(minutesLeft))} min left`;
  const week =
    weeklyUse === null ? '' : `, ${Math.round(weeklyUse * 100)}% of your weekly Claude use is gone`;
  return {
    icon: 'building',
    title: `${running[state]}, ${percent}%`,
    detail: `${money(spent)} spent${left}${week}`,
  };
}
