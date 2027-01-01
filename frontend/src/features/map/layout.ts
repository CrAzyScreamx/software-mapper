import type { Size } from '../../hooks/useSize.ts';
import { sure } from '../../lib/sure.ts';

export type Box = { id: string; col: number; row: number; x: number; y: number; w: number; h: number };
export type Zone = { id: string; x: number; y: number; w: number; h: number };
export type Layout = {
  boxes: Map<string, Box>;
  zones: Zone[];
  /** Space between two columns, always free of boxes. */
  gutter: number;
  /** Free space above each row of boxes. */
  gapAbove: number;
  columns: number;
  height: number;
};
type Group = { id: string; items: { id: string; name: string }[] };

const MOST_COLUMNS = 4;
/** The most space between the tops of two boxes in a column, in the page's text size. */
export const MOST_STEP = 11;
const TALLEST_CARD = 34;

function columnsFor(count: number, { width, em }: Size, between = 1.9) {
  const columns = Math.max(1, Math.min(MOST_COLUMNS, count));
  const zoneGap = between * em;
  const pitch = Math.min(26 * em, (width + zoneGap) / columns);
  const gutter = Math.max(3.1 * em, 0.35 * pitch - 1.3 * em);
  return { columns, pitch, gutter, inset: (gutter - zoneGap) / 2, boxWidth: pitch - gutter };
}

/** Systems side by side, components below each other. All rows line up, so the gaps are free for lines. */
export function layoutComponents(groups: Group[], size: Size): Layout {
  const { em } = size;
  const { columns, pitch, gutter, inset, boxWidth } = columnsFor(groups.length, size);
  const longest = Math.max(0, ...groups.flatMap((group) => group.items.map((item) => item.name.length)));
  const boxHeight = (longest * 0.6 * em > boxWidth - 1.6 * em ? 5.4 : 4) * em;
  const header = 2.7 * em;
  const bottom = 0.6 * em;
  const between = 1.3 * em;
  const least = boxHeight + em;

  const lines: Group[][] = [];
  for (let i = 0; i < groups.length; i += columns) lines.push(groups.slice(i, i + columns));
  const depth = lines.map((line) => Math.max(1, ...line.map((group) => group.items.length)));
  const rows = depth.reduce((sum, n) => sum + n, 0);
  const fixed = lines.length * (header + bottom) + (lines.length - 1) * between;
  const step = Math.max(least, Math.min(MOST_STEP * em, (size.height - fixed) / Math.max(1, rows)));

  const boxes = new Map<string, Box>();
  const zones: Zone[] = [];
  let top = 0;
  let firstRow = 0;
  lines.forEach((line, i) => {
    line.forEach((group, col) => {
      const x = col * pitch + inset;
      zones.push({
        id: group.id,
        x: x - inset,
        y: top,
        w: boxWidth + inset * 2,
        h: header + Math.max(1, group.items.length) * step + bottom,
      });
      group.items.forEach((item, n) => {
        const y = top + header + n * step + (step - boxHeight) / 2;
        boxes.set(item.id, { id: item.id, col, row: firstRow + n, x, y, w: boxWidth, h: boxHeight });
      });
    });
    top += header + sure(depth[i]) * step + bottom + between;
    firstRow += sure(depth[i]);
  });
  return { boxes, zones, gutter, gapAbove: step - boxHeight, columns, height: Math.max(0, top - between) };
}

/** One card for each system. `least` is the smallest card that fits its text. */
export function layoutSystems(ids: string[], least: number, size: Size): Layout {
  const { em } = size;
  const { columns, pitch, gutter, inset, boxWidth } = columnsFor(ids.length, size, 2.9);
  const rows = Math.max(1, Math.ceil(ids.length / columns));
  const gap = 2.4 * em;
  const h = Math.max(least, Math.min(TALLEST_CARD * em, size.height / rows - gap));
  const boxes = new Map<string, Box>();
  ids.forEach((id, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    boxes.set(id, { id, col, row, x: col * pitch, y: gap / 2 + row * (h + gap), w: boxWidth + inset * 2, h });
  });
  return { boxes, zones: [], gutter: gutter - inset * 2, gapAbove: gap, columns, height: rows * (h + gap) };
}
