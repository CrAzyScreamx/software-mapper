import type { Link } from 'shared/api';
import { expect, test } from 'vitest';
import { createFakeApi } from '../../fake/api.ts';
import type { CodeMap } from 'shared/api';
import { layoutComponents, layoutSystems, type Layout } from './layout.ts';
import { linesFor, systemLinks } from './links.ts';
import { labelAt, routeLinks, toPath, type Route } from './routes.ts';
import { moveInto, type Frame } from './view.ts';
import { sure } from '../../lib/sure.ts';

const api = createFakeApi();
const mapOf = (id: string) => api('GET', `/api/repositories/${id}/map`).body as CodeMap;
const sizes = [
  { width: 694, height: 570, em: 14 },
  { width: 1200, height: 900, em: 15.36 },
  { width: 1620, height: 1250, em: 20.48 },
];

/** Boxes that a line passes through, other than at its own two ends. */
function crossings({ points, link }: Route, layout: Layout) {
  return [...layout.boxes.values()]
    .filter((box) =>
      points.slice(1).some(([x2, y2], i) => {
        const [x1, y1] = sure(points[i]);
        const touches =
          Math.max(x1, x2) > box.x + 0.5 &&
          Math.min(x1, x2) < box.x + box.w - 0.5 &&
          Math.max(y1, y2) > box.y + 0.5 &&
          Math.min(y1, y2) < box.y + box.h - 0.5;
        return touches;
      }),
    )
    .map((box) => `${link.from}>${link.to} crosses ${box.id}`);
}

const inside = (routes: Route[], width: number, height: number) =>
  routes.every(({ points }) => points.every(([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height));

const groupsOf = (map: CodeMap) =>
  map.systems.map(({ id }) => ({ id, items: map.components.filter(({ systemId }) => systemId === id) }));

test.each(sizes)('no component line crosses a box at $width px', (size) => {
  for (const id of ['market', 'pricing']) {
    const map = mapOf(id);
    const layout = layoutComponents(groupsOf(map), size);
    const systemOf = new Map(map.components.map((component) => [component.id, component.systemId]));
    for (const { id: selected } of map.components) {
      const { shown } = linesFor(map.links, selected);
      const routes = routeLinks(
        shown,
        layout,
        size.em,
        // As the map draws them.
        0.7,
        (a, b) => systemOf.get(a.id) !== systemOf.get(b.id),
      );
      expect(routes).toHaveLength(shown.length);
      expect(routes.flatMap((route) => crossings(route, layout))).toEqual([]);
      expect(inside(routes, size.width, layout.height)).toBe(true);
    }
  }
});

test.each([1, 2, 3, 5, 8])('no line crosses a card or leaves the map with %i systems all linked', (count) => {
  const size = sure(sizes[0]);
  const ids = Array.from({ length: count }, (_, i) => `s${i}`);
  const links: Link[] = ids.flatMap((from) =>
    ids.filter((to) => to !== from).map((to) => ({ from, to, weight: 1 })),
  );
  const layout = layoutSystems(ids, 300, size);
  const routes = routeLinks(links, layout, size.em, 2.2);
  expect(routes.flatMap((route) => crossings(route, layout))).toEqual([]);
  expect(inside(routes, size.width, layout.height)).toBe(true);
});

test('a straight line and a line around it never share a height, and numbers stay off the cards', () => {
  const size = sure(sizes[0]);
  const layout = layoutSystems(['a', 'b', 'c', 'd', 'e'], 300, size);
  const links = ['a>b', 'e>a', 'e>b', 'c>b', 'a>c'].map((text) => {
    const [from = '', to = ''] = text.split('>');
    return { from, to, weight: 1 };
  });
  const routes = routeLinks(links, layout, size.em, 2.2);
  const b = sure(layout.boxes.get('b'));
  const heights = routes
    .flatMap(({ points }) => [sure(points[0]), sure(points.at(-1))])
    .filter(([x]) => x <= b.x && x > b.x - layout.gutter - 1)
    .map(([, y]) => y);
  // The line from a to b has two ends here, at one height.
  expect(new Set(heights).size).toBe(heights.length - 1);
  for (const route of routes) {
    const { left, top } = labelAt(route, layout.gutter);
    const covered = [...layout.boxes.values()].filter(
      (box) => left > box.x - 7 && left < box.x + box.w + 7 && top > box.y && top < box.y + box.h,
    );
    expect(covered).toEqual([]);
  }
});

test('large maps draw only the eight strongest lines of the selection', () => {
  const links = Array.from({ length: 30 }, (_, i) => ({
    from: i < 20 ? 'a' : `x${i}`,
    to: `b${i}`,
    weight: i,
  }));
  const { shown, hot } = linesFor(links, 'a');
  expect(shown.map(({ weight }) => weight)).toEqual([19, 18, 17, 16, 15, 14, 13, 12]);
  expect(hot.size).toBe(8);
  expect(linesFor(links, null).shown).toEqual([]);
  expect(linesFor(links.slice(0, 25), null).shown).toHaveLength(25);
});

test('system links count the component links behind them and skip links inside a system', () => {
  const found = systemLinks(mapOf('market')).map(({ from, to, count }) => `${from}>${to}:${count}`);
  expect(found.toSorted()).toEqual(['s0>s1:4', 's1>s2:1', 's1>s3:3', 's2>s3:2']);
});

test('corners are rounded, and less so where a stretch is short', () => {
  expect(
    toPath([
      [0, 0],
      [40, 0],
      [40, 10],
      [80, 10],
    ]),
  ).toBe('M0.0 0.0L35.0 0.0Q40.0 0.0 40.0 5.0L40.0 5.0Q40.0 10.0 45.0 10.0L80.0 10.0');
});

test('the map moves only for a box out of sight, and never past its edge', () => {
  const frame: Frame = {
    width: 1000,
    height: 600,
    side: 10,
    top: 80,
    bottom: 80,
    whole: { width: 1000, height: 2000 },
  };
  const start = { x: 10, y: 80, zoom: 1 };
  const at = (y: number) => moveInto(start, { x: 0, y, w: 100, h: 60 }, frame).y;
  expect(moveInto(start, { x: 0, y: 100, w: 100, h: 60 }, frame)).toBe(start);
  // In the middle of the page.
  expect(at(1000)).toBe(300 - 1030);
  // The last box: the lower edge of the map meets that of the page.
  expect(at(1780)).toBe(600 - 1920);
});
