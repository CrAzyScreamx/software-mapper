import type { CodeMap, Component } from 'shared/api';
import { number } from '../../lib/format.ts';
import { sure } from '../../lib/sure.ts';
import { Canvas, item } from './Canvas.tsx';
import { layoutComponents } from './layout.ts';
import { line } from './line.ts';
import { linesFor } from './links.ts';
import { Node, type Tone } from './Node.tsx';
import { routeLinks } from './routes.ts';
import { ZoneBox } from './ZoneBox.tsx';

type Props = {
  map: Pick<CodeMap, 'systems' | 'components' | 'links'>;
  above: number;
  selected?: string | null;
  onPick?: (id: string) => void;
  /** Where a finished component opens, on a map without a selection. */
  linkTo?: (id: string) => string;
  /** What a component without an explanation says. */
  waiting?: string;
};

const toneOf = ({ state }: Component, near: boolean): Tone => {
  if (state === 'waiting') return 'waiting';
  if (state === 'explaining') return 'working';
  return near ? 'near' : 'plain';
};

export function ComponentsMap({ map, above, selected = null, onPick, linkTo, waiting = 'Waiting' }: Props) {
  const { shown, hot } = linesFor(map.links, selected);
  const near = new Set([...hot].flatMap((link) => [link.from, link.to]));
  const byId = new Map(map.components.map((component) => [component.id, component]));
  const systemOf = (id: string) => byId.get(id)?.systemId;
  const done = (id: string) => byId.get(id)?.state === 'done';
  const detailOf = ({ state, lines }: Component) =>
    state === 'waiting' ? waiting : state === 'explaining' ? 'Explaining' : `${number(lines)} lines`;
  const groups = map.systems.map((system) => ({
    id: system.id,
    items: map.components.filter((component) => component.systemId === system.id),
  }));
  return (
    <Canvas label="Components" above={above} selected={selected}>
      {(size) => {
        const layout = layoutComponents(groups, size);
        const routes = routeLinks(shown, layout, size.em, 0.7, (a, b) => systemOf(a.id) !== systemOf(b.id));
        return {
          height: layout.height,
          items: [
            ...layout.zones.map((zone, i) =>
              item(`system ${zone.id}`, zone, <ZoneBox name={sure(map.systems[i]).name} />, -1),
            ),
            ...groups.flatMap((group) =>
              group.items.map((component) =>
                item(
                  component.id,
                  sure(layout.boxes.get(component.id)),
                  <Node
                    name={component.name}
                    detail={detailOf(component)}
                    tone={toneOf(component, near.has(component.id))}
                    selected={component.id === selected}
                    to={component.state === 'done' ? linkTo?.(component.id) : undefined}
                    onPick={
                      onPick &&
                      (() => {
                        onPick(component.id);
                      })
                    }
                  />,
                ),
              ),
            ),
          ],
          lines: routes
            .toSorted((a, b) => Number(hot.has(a.link)) - Number(hot.has(b.link)))
            .map(({ link: { from, to }, link, points }) =>
              line(
                from,
                to,
                points,
                hot.has(link) ? 'lit' : selected ? 'dim' : done(from) && done(to) ? 'plain' : 'faint',
              ),
            ),
        };
      }}
    </Canvas>
  );
}
