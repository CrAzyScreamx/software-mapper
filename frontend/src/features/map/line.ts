import { MarkerType } from '@xyflow/react';
import type { Drawing } from './Canvas.tsx';
import { color } from '../../lib/palette.ts';
import { toPath, type Point } from './routes.ts';

const LOOKS = {
  /** Of the selected box. */
  lit: { stroke: color.accent, strokeWidth: 2 },
  plain: { stroke: color.light, strokeWidth: 1 },
  dim: { stroke: color.edge, strokeWidth: 1, opacity: 0.55 },
  /** One of its ends isn't explained yet. */
  faint: { stroke: color.rule, strokeWidth: 1 },
};
const ARROW = {
  type: MarkerType.ArrowClosed,
  color: color.accent,
  width: 20,
  height: 20,
  markerUnits: 'userSpaceOnUse',
};

export const line = (
  source: string,
  target: string,
  points: Point[],
  look: keyof typeof LOOKS,
): Drawing['lines'][number] => ({
  id: `${source}|${target}`,
  type: 'line',
  source,
  target,
  data: { path: toPath(points) },
  style: LOOKS[look],
  zIndex: 0,
  ...(look === 'lit' && { markerEnd: ARROW }),
});
