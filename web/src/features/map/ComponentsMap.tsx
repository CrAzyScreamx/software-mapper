import type { CodeMap, Component } from 'shared/api';
import { number } from '../../lib/format.ts';
import { Canvas } from './Canvas.tsx';
import { layoutComponents } from './layout.ts';
import { Lines } from './Lines.tsx';
import { linesFor } from './links.ts';
import { Node, type Tone } from './Node.tsx';
import { routeLinks } from './routes.ts';
import { ZoneBox } from './ZoneBox.tsx';
import { sure } from '../../lib/sure.ts';

type Props = {
  map: Pick<CodeMap, 'systems' | 'components' | 'links'>;
  selected?: string | null;
  onPick?: (id: string) => void;
  /** Where a finished component opens, on a map without a selection. */
  linkTo?: (id: string) => string;
};

const toneOf = (component: Component, near: boolean): Tone => {
  if (component.state === 'waiting') return 'waiting';
  if (component.state === 'explaining') return 'working';
  return near ? 'near' : 'plain';
};
const detailOf = ({ state, lines }: Component) =>
  state === 'waiting' ? 'Waiting' : state === 'explaining' ? 'Explaining' : `${number(lines)} lines`;

export function ComponentsMap({ map, selected = null, onPick, linkTo }: Props) {
  const { shown, hot } = linesFor(map.links, selected);
  const near = new Set([...hot].flatMap((link) => [link.from, link.to]));
  const byId = new Map(map.components.map((component) => [component.id, component]));
  const done = (id: string) => byId.get(id)?.state === 'done';
  const groups = map.systems.map((system) => ({
    id: system.id,
    items: map.components.filter((component) => component.systemId === system.id),
  }));
  return (
    <Canvas {...((onPick || linkTo) && { label: 'Components' })}>
      {(size) => {
        const layout = layoutComponents(groups, size);
        const systemOf = (id: string) => byId.get(id)?.systemId;
        const routes = routeLinks(shown, layout, size.em, 0.36, (a, b) => systemOf(a.id) !== systemOf(b.id));
        return {
          height: layout.height,
          content: (
            <>
              {layout.zones.map((zone, i) => (
                <ZoneBox key={zone.id} zone={zone} name={sure(map.systems[i]).name} />
              ))}
              <Lines
                routes={routes}
                height={layout.height}
                selected={selected}
                isHot={({ link }) => hot.has(link)}
                isFaded={({ link }) => !done(link.from) || !done(link.to)}
              />
              {groups.flatMap((group) =>
                group.items.map((component) => (
                  <Node
                    key={component.id}
                    name={component.name}
                    detail={detailOf(component)}
                    tone={toneOf(component, near.has(component.id))}
                    selected={component.id === selected}
                    to={component.state === 'done' ? linkTo?.(component.id) : undefined}
                    place={sure(layout.boxes.get(component.id))}
                    onPick={
                      onPick &&
                      (() => {
                        onPick(component.id);
                      })
                    }
                  />
                )),
              )}
            </>
          ),
        };
      }}
    </Canvas>
  );
}
