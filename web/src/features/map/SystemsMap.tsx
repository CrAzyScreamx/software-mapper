import Box from '@mui/material/Box';
import { Hidden } from '../../components/Hidden.tsx';
import type { CodeMap } from 'shared/api';
import { clamp } from '../../lib/clamp.ts';
import { number } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { Canvas } from './Canvas.tsx';
import { layoutSystems } from './layout.ts';
import { Lines } from './Lines.tsx';
import { linesFor, systemLinks } from './links.ts';
import { routeLinks, type Route } from './routes.ts';
import { sure } from '../../lib/sure.ts';

type Props = {
  map: Pick<CodeMap, 'systems' | 'components' | 'links'>;
  selected: string | null;
  onPick: (systemId: string) => void;
};

/** Above the last stretch, or beside it when the line runs straight up or down. */
const labelAt = ({ points }: Route) => {
  const [a, b] = [sure(points.at(-2)), sure(points.at(-1))];
  const upright = a[0] === b[0];
  return {
    left: (a[0] + b[0]) / 2,
    top: (a[1] + b[1]) / 2,
    transform: upright ? 'translate(60%, -50%)' : 'translate(-50%, -115%)',
  };
};

export function SystemsMap({ map, selected, onPick }: Props) {
  const links = systemLinks(map);
  const { shown, hot } = linesFor(links, selected);
  const near = new Set([...hot].flatMap((link) => [link.from, link.to]));
  const counts = new Map(links.map((link) => [`${link.from}|${link.to}`, link.count]));
  const parts = map.systems.map((system) =>
    map.components.filter((component) => component.systemId === system.id),
  );
  const most = Math.max(0, ...parts.map((list) => list.length));
  return (
    <Canvas label="Systems">
      {(size) => {
        const layout = layoutSystems(
          map.systems.map((system) => system.id),
          (13.5 + most * 1.8) * size.em,
          size,
        );
        const routes = routeLinks(shown, layout, size.em, 2.2);
        return {
          height: layout.height,
          content: (
            <>
              <Lines
                routes={routes}
                height={layout.height}
                selected={selected}
                isHot={({ link }) => hot.has(link)}
              />
              {map.systems.map((system, i) => {
                const on = system.id === selected;
                const { x, y, w, h } = sure(layout.boxes.get(system.id));
                return (
                  <Box
                    key={system.id}
                    component="button"
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      onPick(system.id);
                    }}
                    sx={{
                      position: 'absolute',
                      boxSizing: 'border-box',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '.5rem',
                      p: '1rem',
                      font: 'inherit',
                      color: color.ink,
                      textAlign: 'left',
                      overflow: 'hidden',
                      overflowWrap: 'break-word',
                      cursor: 'pointer',
                      borderRadius: '8px',
                      border: `1px solid ${on || near.has(system.id) ? color.accent : color.rule}`,
                      background: on ? color.raise : color.dark,
                      '&:hover': { borderColor: color.light },
                    }}
                    style={{ left: x, top: y, width: w, height: h }}
                  >
                    <Box component="span" sx={{ fontWeight: 650, fontSize: '1.1em' }}>
                      {system.name}
                    </Box>
                    <Box
                      component="span"
                      sx={{
                        color: color.light,
                        ...clamp(4),
                        flex: 'none',
                      }}
                    >
                      {system.explanation}
                    </Box>
                    <Box
                      component="span"
                      sx={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '.3rem',
                        mt: 'auto',
                        fontWeight: 600,
                      }}
                    >
                      {sure(parts[i]).map((component) => (
                        <Box
                          component="span"
                          key={component.id}
                          title={component.name}
                          sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                        >
                          {component.name}
                        </Box>
                      ))}
                    </Box>
                    <Box component="span" sx={{ color: color.light }}>
                      {number(sure(parts[i]).reduce((sum, component) => sum + component.lines, 0))} lines
                    </Box>
                  </Box>
                );
              })}
              {routes
                .filter(({ link }) => links.length <= 25 || hot.has(link))
                .map((route) => (
                  <Box
                    key={`${route.link.from}|${route.link.to}`}
                    component="span"
                    sx={{
                      position: 'absolute',
                      p: '0 2px',
                      background: color.ground,
                      fontSize: '.93em',
                      lineHeight: 1.2,
                      color: color.light,
                      pointerEvents: 'none',
                    }}
                    style={labelAt(route)}
                  >
                    <Hidden>Connections: </Hidden>
                    {counts.get(`${route.link.from}|${route.link.to}`)}
                  </Box>
                ))}
            </>
          ),
        };
      }}
    </Canvas>
  );
}
