import Box from '@mui/material/Box';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { clamp } from '../../lib/clamp.ts';
import { SkipLink } from '../../components/SkipLink.tsx';
import { color } from '../../lib/palette.ts';

export type Tone = 'plain' | 'near' | 'waiting' | 'working';

type Props = {
  name: string;
  detail: string;
  title?: string;
  tone: Tone;
  selected?: boolean;
  place: { x: number; y: number; w: number; h: number };
  /** Without `onPick` and `to`, the box is only a picture. */
  onPick?: (() => void) | undefined;
  to?: string | undefined;
  autoFocus?: boolean;
};

/** Arrow keys move to the closest box in that direction. */
export function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    event.key
  ];
  const here = (event.target as HTMLElement).closest<HTMLElement>('button, a');
  if (!direction || !here || event.ctrlKey || event.metaKey || event.altKey) return;
  const [dx, dy] = direction as [number, number];
  const at = here.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const box of event.currentTarget.querySelectorAll<HTMLElement>('button, a:not([href^="#"])')) {
    const to = box.getBoundingClientRect();
    const [x, y] = [
      to.left + to.width / 2 - at.left - at.width / 2,
      to.top + to.height / 2 - at.top - at.height / 2,
    ];
    const forward = x * dx + y * dy;
    const distance = forward + 3 * Math.abs(x * dy + y * dx);
    if (box !== here && forward > 1 && distance < least) [best, least] = [box, distance];
  }
  if (!best) return;
  event.preventDefault();
  best.focus();
}

/** Appears on focus, right after the chosen box. The panel itself comes after all other boxes. */
export const GoToDetails = ({ place }: Pick<Props, 'place'>) => (
  <SkipLink to="details" style={{ left: place.x, top: place.y + place.h + 3 }}>
    Go to details
  </SkipLink>
);

export function Node({
  name,
  detail,
  title,
  tone,
  selected = false,
  place,
  onPick,
  to,
  autoFocus = false,
}: Props) {
  const quiet = tone === 'waiting' || tone === 'working';
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected && onPick) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // Only when the selection moves, not on each redraw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  const border =
    selected || tone === 'near' || tone === 'working' ? color.accent : quiet ? color.edge : color.rule;
  return (
    <>
      <Box
        ref={ref}
        component={onPick ? 'button' : to ? Link : 'div'}
        {...(to && { to })}
        {...(onPick && { type: 'button', onClick: onPick, 'aria-pressed': selected, autoFocus })}
        title={title ?? name}
        lang="en"
        sx={{
          position: 'absolute',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          p: '0 .75rem',
          font: 'inherit',
          textDecoration: 'none',
          lineHeight: 1.4,
          textAlign: 'left',
          overflow: 'hidden',
          borderRadius: '6px',
          border: `1px ${quiet ? 'dashed' : 'solid'} ${border}`,
          background: selected ? color.accent : quiet ? color.zone : color.dark,
          color: selected ? color.on : quiet ? color.light : color.ink,
          ...((onPick || to) && {
            cursor: 'pointer',
            '&:not([aria-pressed="true"]):hover': { borderColor: color.light },
          }),
        }}
        style={{ left: place.x, top: place.y, width: place.w, height: place.h }}
      >
        <Box
          component="span"
          sx={{
            fontWeight: 600,
            ...clamp(2),
            overflowWrap: 'break-word',
            hyphens: 'auto',
          }}
        >
          {name}
        </Box>
        <Box
          component="span"
          sx={{
            fontSize: '.93em',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            color: selected ? color.on : color.light,
          }}
        >
          {detail}
        </Box>
      </Box>
      {selected && onPick && <GoToDetails place={place} />}
    </>
  );
}
