import Box from '@mui/material/Box';
import type { CodeMap } from 'shared/api';
import { Hidden } from '../../components/Hidden.tsx';
import { color } from '../../lib/palette.ts';
import { sure } from '../../lib/sure.ts';
import { Canvas, item } from './Canvas.tsx';
import { layoutSystems } from './layout.ts';
import { line } from './line.ts';
import { linesFor, systemLinks } from './links.ts';
import { labelAt, routeLinks } from './routes.ts';
import { SystemCard } from './SystemCard.tsx';

type Props = {
  map: Pick<CodeMap, 'systems' | 'components' | 'links'>;
  above: number;
  selected: string | null;
  onPick: (systemId: string) => void;
};

export function SystemsMap({ map, above, selected, onPick }: Props) {
  const links = systemLinks(map);
  const { shown, hot } = linesFor(links, selected);
  const near = new Set([...hot].flatMap((link) => [link.from, link.to]));
  const counts = new Map(links.map((link) => [`${link.from}|${link.to}`, link.count]));
  const parts = map.systems.map((system) =>
    map.components.filter((component) => component.systemId === system.id),
  );
  const most = Math.max(0, ...parts.map((list) => list.length));
  return (
    <Canvas label="Systems" above={above} selected={selected}>
      {(size) => {
        const layout = layoutSystems(
          map.systems.map((system) => system.id),
          (14.6 + most * 1.8) * size.em,
          size,
        );
        const routes = routeLinks(shown, layout, size.em, 2.2);
        return {
          height: layout.height,
          items: [
            ...map.systems.map((system, i) =>
              item(
                system.id,
                sure(layout.boxes.get(system.id)),
                <SystemCard
                  system={system}
                  components={sure(parts[i])}
                  selected={system.id === selected}
                  near={near.has(system.id)}
                  onPick={() => {
                    onPick(system.id);
                  }}
                />,
              ),
            ),
            ...routes.map((route) => {
              const key = `${route.link.from}|${route.link.to}`;
              const { left, top, transform } = labelAt(route, layout.gutter);
              return item(
                `count ${key}`,
                { x: left, y: top, w: 1, h: 1 },
                <Box
                  component="span"
                  sx={{
                    position: 'absolute',
                    p: '0 .2rem',
                    background: color.ground,
                    fontSize: '.94em',
                    lineHeight: 1.2,
                    color: color.light,
                  }}
                  style={{ transform }}
                >
                  <Hidden>Connections: </Hidden>
                  {counts.get(key)}
                </Box>,
              );
            }),
          ],
          lines: routes
            .toSorted((a, b) => Number(hot.has(a.link)) - Number(hot.has(b.link)))
            .map(({ link, points }) => line(link.from, link.to, points, hot.has(link) ? 'lit' : 'dim')),
        };
      }}
    </Canvas>
  );
}
