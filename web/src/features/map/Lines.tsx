import { color } from '../../lib/palette.ts';
import { toPath, type Route } from './routes.ts';

type Props = {
  routes: Route[];
  height: number;
  selected: string | null;
  isHot: (route: Route) => boolean;
  isFaded?: (route: Route) => boolean;
};

export function Lines({ routes, height, selected, isHot, isFaded }: Props) {
  const quiet = selected ? 0.45 : 0.8;
  const ordered = routes.toSorted((a, b) => Number(isHot(a)) - Number(isHot(b)));
  return (
    <svg
      aria-hidden="true"
      width="100%"
      height={height}
      style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
    >
      {ordered.map((route) => {
        const hot = isHot(route);
        return (
          <path
            key={`${route.link.from}|${route.link.to}`}
            d={toPath(route.points)}
            fill="none"
            stroke={hot ? color.accent : color.edge}
            strokeWidth={hot ? 2 : 1}
            strokeDasharray={hot && route.link.to === selected ? '4 4' : undefined}
            opacity={hot ? 1 : isFaded?.(route) ? 0.15 : quiet}
          />
        );
      })}
    </svg>
  );
}
