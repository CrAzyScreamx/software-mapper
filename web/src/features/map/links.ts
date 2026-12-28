import type { CodeMap, Link } from 'shared/api';

const SMALL_MAP = 25;
const MOST_LINES = 8;

const strongest = (a: Link, b: Link) => b.weight - a.weight;

/** What a part uses and what uses it, strongest first. */
export const linksOf = (links: Link[], id: string) => ({
  uses: links
    .filter((link) => link.from === id)
    .toSorted(strongest)
    .map((link) => link.to),
  usedBy: links
    .filter((link) => link.to === id)
    .toSorted(strongest)
    .map((link) => link.from),
});

/** Small maps show every line faintly. Larger ones show the strongest lines of the selected part only. */
export function linesFor(links: Link[], selected: string | null) {
  const mine = links
    .filter((link) => link.from === selected || link.to === selected)
    .toSorted(strongest)
    .slice(0, MOST_LINES);
  return { shown: links.length <= SMALL_MAP ? links : mine, hot: new Set(mine) };
}

/** Links between systems, with the number of component links behind each. */
export function systemLinks(map: Pick<CodeMap, 'components' | 'links'>) {
  const systemOf = new Map(map.components.map((component) => [component.id, component.systemId]));
  const found = new Map<string, Link & { count: number }>();
  for (const { from, to, weight } of map.links) {
    const [a, b] = [systemOf.get(from), systemOf.get(to)];
    if (!a || !b || a === b) continue;
    const key = `${a}|${b}`;
    const old = found.get(key) ?? { from: a, to: b, weight: 0, count: 0 };
    found.set(key, { ...old, weight: old.weight + weight, count: old.count + 1 });
  }
  return [...found.values()];
}

export function mostConnected(map: Pick<CodeMap, 'components' | 'links'>) {
  const total = new Map<string, number>();
  for (const { from, to, weight } of map.links) {
    total.set(from, (total.get(from) ?? 0) + weight);
    total.set(to, (total.get(to) ?? 0) + weight);
  }
  return map.components.toSorted((a, b) => (total.get(b.id) ?? 0) - (total.get(a.id) ?? 0))[0]?.id ?? null;
}
