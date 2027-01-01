import type { Link } from 'shared/api';
import { sure } from '../../lib/sure.ts';
import type { Box, Layout } from './layout.ts';

export type Point = [x: number, y: number];
export type Route = { link: Link; points: Point[] };

type Side = 'left' | 'right';
type Plan = { link: Link; from: Box; to: Box; out: Side; in: Side; upright: boolean; straight: boolean };

const middle = (box: Box) => box.y + box.h / 2;

/** Gives each member of a group its own place, spread evenly around 0. */
function spread<T>(groups: Map<string, { item: T; order: number }[]>, step: number, space: number) {
  const offsets = new Map<string, Map<T, number>>();
  for (const [key, members] of groups) {
    const gap = Math.min(step, space / members.length);
    const sorted = members.toSorted((a, b) => a.order - b.order);
    offsets.set(key, new Map(sorted.map(({ item }, i) => [item, (i - (sorted.length - 1) / 2) * gap])));
  }
  return (key: string, item: T) => offsets.get(key)?.get(item) ?? 0;
}

function plan(link: Link, from: Box, to: Box, columns: number): Plan {
  const distance = to.col - from.col;
  // Boxes in one column meet at its right side, or at the left side of the last column.
  const same: Side = from.col < columns - 1 || columns === 1 ? 'right' : 'left';
  return {
    link,
    from,
    to,
    out: distance > 0 ? 'right' : distance < 0 ? 'left' : same,
    in: distance > 0 ? 'left' : distance < 0 ? 'right' : same,
    upright: distance === 0 && Math.abs(to.row - from.row) === 1 && Math.abs(to.y - from.y) < from.h * 5,
    straight: Math.abs(distance) === 1 && to.row === from.row,
  };
}

/**
 * Lines run only in the gaps between columns and rows, so they never cross a box.
 * `blocked` says that something, such as a system's title, sits between two boxes of one column.
 */
export function routeLinks(
  links: Link[],
  layout: Layout,
  em: number,
  portStep = 0.36,
  blocked?: (a: Box, b: Box) => boolean,
): Route[] {
  const { boxes, gutter, gapAbove, columns } = layout;
  const plans = links.flatMap((link) => {
    const from = boxes.get(link.from);
    const to = boxes.get(link.to);
    if (!from || !to || from === to) return [];
    const made = plan(link, from, to, columns);
    return [{ ...made, upright: made.upright && !blocked?.(from, to) }];
  });

  const ports = new Map<string, { item: string; order: number }[]>();
  const upright = new Map<string, { item: Plan; order: number }[]>();
  const vertical = new Map<string, { item: string; order: number }[]>();
  const across = new Map<string, { item: Plan; order: number }[]>();
  const add = <T>(groups: Map<string, { item: T; order: number }[]>, key: string, item: T, order: number) =>
    groups.set(key, [...(groups.get(key) ?? []), { item, order }]);

  const channel = (box: Box, side: Side) => String(side === 'right' ? box.col + 1 : box.col);
  // The two boxes that face each other across a gap share its heights, so no line there covers another.
  const port = (box: Box, side: Side) => `${channel(box, side)}|${box.row}`;
  const name = (p: Plan, end: 'from' | 'to') => `${p.link.from}|${p.link.to}|${end}`;
  const far = (p: Plan) => channel(p.from, p.out) !== channel(p.to, p.in);

  for (const p of plans) {
    if (p.upright) {
      add(upright, [p.from.id, p.to.id].toSorted().join('|'), p, p.from.row);
      continue;
    }
    add(ports, port(p.from, p.out), name(p, 'from'), middle(p.to));
    if (p.straight) continue;
    add(ports, port(p.to, p.in), name(p, 'to'), middle(p.from));
    add(vertical, channel(p.from, p.out), name(p, 'from'), middle(p.to));
    if (!far(p)) continue;
    add(vertical, channel(p.to, p.in), name(p, 'to'), middle(p.from));
    add(across, String(p.to.row), p, middle(p.from));
  }

  const boxHeight = Math.min(Infinity, ...[...boxes.values()].map((box) => box.h));
  const portAt = spread(ports, portStep * em, boxHeight - em);
  const uprightAt = spread(upright, 0.8 * em, 2 * em);
  const verticalAt = spread(vertical, 0.32 * em, gutter - 0.6 * em);
  const acrossAt = spread(across, 0.3 * em, Math.max(4, gapAbove / 2 - 2));

  const edge = (box: Box, side: Side) => (side === 'right' ? box.x + box.w : box.x);
  const lane = (box: Box, side: Side) => edge(box, side) + (side === 'right' ? gutter / 2 : -gutter / 2);

  return plans.map((p) => {
    const { link, from, to } = p;
    if (p.upright) {
      const x = from.x + from.w / 2 + uprightAt([from.id, to.id].toSorted().join('|'), p);
      const down = to.y > from.y;
      return {
        link,
        points: [
          [x, down ? from.y + from.h : from.y],
          [x, down ? to.y : to.y + to.h],
        ],
      };
    }
    const startX = edge(from, p.out);
    const endX = edge(to, p.in);
    const startY = middle(from) + portAt(port(from, p.out), name(p, 'from'));
    if (p.straight)
      return {
        link,
        points: [
          [startX, startY],
          [endX, startY],
        ],
      };
    const endY = middle(to) + portAt(port(to, p.in), name(p, 'to'));
    const firstX = lane(from, p.out) + verticalAt(channel(from, p.out), name(p, 'from'));
    if (!far(p))
      return {
        link,
        points: [
          [startX, startY],
          [firstX, startY],
          [firstX, endY],
          [endX, endY],
        ],
      };
    const lastX = lane(to, p.in) + verticalAt(channel(to, p.in), name(p, 'to'));
    const y = to.y - Math.min(gapAbove / 4, 1.2 * em) + acrossAt(String(to.row), p);
    return {
      link,
      points: [
        [startX, startY],
        [firstX, startY],
        [firstX, y],
        [lastX, y],
        [lastX, endY],
        [endX, endY],
      ],
    };
  });
}

const CORNER = 12;
/** The point at `length` from `to`, on the way to `from`. */
const back = (from: Point, to: Point, length: number) => {
  const distance = Math.hypot(from[0] - to[0], from[1] - to[1]);
  const part = distance ? length / distance : 0;
  return [to[0] + (from[0] - to[0]) * part, to[1] + (from[1] - to[1]) * part];
};
const text = (point: number[]) => point.map((n) => n.toFixed(1)).join(' ');

/** An SVG path with rounded corners. */
export function toPath(points: Point[]) {
  return points
    .map((point, i) => {
      const [before, after] = [points[i - 1], points[i + 1]];
      if (!before) return `M${text(point)}`;
      if (!after) return `L${text(point)}`;
      const shortest = Math.min(
        ...[before, after].map((other) => Math.hypot(other[0] - point[0], other[1] - point[1])),
      );
      const size = Math.min(CORNER, shortest / 2);
      return `L${text(back(before, point, size))}Q${text(point)} ${text(back(after, point, size))}`;
    })
    .join('');
}

/** Where a line's number goes: in the middle of the gap it ends in, where no box is and each line has its own height. */
export function labelAt({ points }: Route, gutter: number) {
  const [a, b] = [sure(points.at(-2)), sure(points.at(-1))];
  if (points.length > 2)
    return {
      left: b[0] + (Math.sign(a[0] - b[0]) * gutter) / 2,
      top: b[1],
      transform: 'translate(-50%, -50%)',
    };
  // Above a line that runs straight across, or beside one that runs straight up or down.
  return {
    left: (a[0] + b[0]) / 2,
    top: (a[1] + b[1]) / 2,
    transform: a[0] === b[0] ? 'translate(60%, -50%)' : 'translate(-50%, -115%)',
  };
}
