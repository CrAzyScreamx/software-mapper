import type { Build, RepositoryStatus } from 'shared/api';
import { count } from '../../lib/format.ts';

export const isRunning = ({ state }: Build) =>
  state === 'queued' ||
  state === 'reading' ||
  state === 'grouping' ||
  state === 'explaining' ||
  state === 'indexing';

const titles: Record<Build['state'], string> = {
  queued: 'Waiting to start',
  reading: 'Reading the code',
  grouping: 'Grouping into systems',
  explaining: 'Explaining the parts',
  indexing: 'Preparing search',
  stopped: 'Build stopped',
  limit: 'Stopped at the limit',
  failed: 'Build failed',
  done: 'Mapped',
};

const finishedParts = ({ map }: Build) => map.components.filter(({ state }) => state === 'done').length;

export const lostText = (status: RepositoryStatus) => ({
  title: status === 'failed' ? 'The last update failed' : 'The last update stopped',
  note: 'The map is from before it.',
});

export function buildText(build: Build) {
  const { state, waitingFor } = build;
  const title = waitingFor ? `Waiting for ${waitingFor} to finish` : titles[state];
  if (isRunning(build)) return { title, note: 'You can leave this page. The build goes on.' };
  if (state === 'done') return { title, note: 'Every part is on the map.' };
  const finished = finishedParts(build);
  return {
    title,
    note:
      finished === 0
        ? 'No part was finished.'
        : finished === 1
          ? 'The finished part is saved.'
          : `The ${finished} finished parts are saved.`,
  };
}

export type Step = { name: string; at: 'done' | 'now' | 'later'; detail: string };

/** Which step a build is at. One that ended early doesn't say, so its map does. */
export function stepsOf(build: Build): Step[] {
  const all = build.map.components.length;
  const finished = finishedParts(build);
  const order = { queued: -1, reading: 0, grouping: 1, explaining: 2, indexing: 3, done: 4 };
  const now =
    build.state === 'stopped' || build.state === 'limit' || build.state === 'failed'
      ? // Reading the code is the first tenth.
        all === 0
        ? Number(build.percent >= 10)
        : finished < all
          ? 2
          : 3
      : order[build.state];
  return ['Copy and read the code', 'Group into systems', 'Explain the parts', 'Prepare search'].map(
    (name, i) => {
      const at = i < now ? 'done' : i === now ? 'now' : 'later';
      return { name, at, detail: at === 'done' ? 'Done' : at === 'now' && i === 2 ? partsText(build) : '' };
    },
  );
}

export const partsText = (build: Build) => `${finishedParts(build)} of ${build.map.components.length}`;

/** Files that aren't on the map as they should be. */
export const leftOut = ({ misreadFiles, leftOutFiles }: Build) =>
  [
    misreadFiles > 0 && `${count(misreadFiles, 'file')} could be read only partly.`,
    leftOutFiles > 0 && `${count(leftOutFiles, 'file')} left out: generated, too large or unreadable.`,
  ].filter((text) => text !== false);
