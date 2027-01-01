import Box from '@mui/material/Box';
import { useSize } from '../../hooks/useSize.ts';
import { color } from '../../lib/palette.ts';
import { Node } from '../map/Node.tsx';
import { routeLinks, toPath } from '../map/routes.ts';

const systems = ['Storefront', 'API', 'Worker', 'Shared data'];
const parts: [name: string, col: number, row: number, lines: string][] = [
  ['Catalog', 0, 0, '2,140'],
  ['Checkout', 0, 1, '1,960'],
  ['Cart', 0, 2, '1,180'],
  ['Orders', 1, 0, '3,260'],
  ['Payments', 1, 1, '1,890'],
  ['Sessions', 1, 2, '1,420'],
  ['Invoices', 2, 1, '1,120'],
  ['Emails', 2, 2, '760'],
  ['Database', 3, 0, '980'],
];
const CHOSEN = 'Payments';
const links = [
  ['Checkout', CHOSEN],
  ['Orders', CHOSEN],
  [CHOSEN, 'Invoices'],
  [CHOSEN, 'Database'],
].map(([from = '', to = '']) => ({ from, to, weight: 1 }));

/** A still map beside the sign-in form, with the boxes and lines of the real one. */
export function Picture() {
  const [ref, size] = useSize();
  const { width, height, em } = size ?? { width: 0, height: 0, em: 16 };
  const column = width / systems.length;
  const boxWidth = Math.min(column - 3.5 * em, 15 * em);
  const gutter = column - boxWidth;
  const step = Math.min(height * 0.21, 13 * em);
  const boxes = new Map(
    parts.map(([id, col, row]) => {
      const [w, h] = [boxWidth, 4.5 * em];
      return [
        id,
        { id, col, row, w, h, x: col * column + 1.75 * em, y: height / 2 + (row - 1) * step - h / 2 },
      ];
    }),
  );
  const layout = { boxes, zones: [], gutter, gapAbove: step - 4.5 * em, columns: systems.length, height };
  const near = new Set(links.flatMap(({ from, to }) => [from, to]));
  return (
    <Box ref={ref} aria-hidden="true" sx={{ position: 'relative', overflow: 'hidden' }}>
      {systems.map((name, i) => (
        <Box
          key={name}
          sx={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            boxSizing: 'border-box',
            p: '2rem 1.75rem',
            fontSize: '1.25rem',
            fontWeight: 700,
            ...(i > 0 && { borderLeft: `1px solid ${color.rule}` }),
          }}
          style={{ left: `${i * 25}%`, width: '25%' }}
        >
          {name}
        </Box>
      ))}
      <svg
        width="100%"
        height="100%"
        fill="none"
        stroke={color.accent}
        strokeWidth="2"
        style={{ position: 'absolute', inset: 0 }}
      >
        {routeLinks(links, layout, em, 1.5).map(({ link, points }) => (
          <path key={`${link.from}|${link.to}`} d={toPath(points)} />
        ))}
      </svg>
      {parts.map(([name, , , lines]) => {
        const box = boxes.get(name);
        return (
          box && (
            <div
              key={name}
              style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h }}
            >
              <Node
                name={name}
                detail={`${lines} lines`}
                tone={near.has(name) ? 'near' : 'plain'}
                selected={name === CHOSEN}
              />
            </div>
          )
        );
      })}
    </Box>
  );
}
