import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SkipLink } from '../../components/SkipLink.tsx';
import { StatusIcon } from '../../components/StatusIcon.tsx';
import { clamp } from '../../lib/clamp.ts';
import { color } from '../../lib/palette.ts';

export type Tone = 'plain' | 'near' | 'waiting' | 'working';

type Props = {
  name: string;
  detail: string;
  title?: string;
  tone: Tone;
  selected?: boolean;
  /** Without `onPick` and `to`, the box is only a picture. */
  onPick?: (() => void) | undefined;
  to?: string | undefined;
  autoFocus?: boolean;
};

/** Appears on focus, right after the chosen box. The panel itself comes after all other boxes. */
export const GoToDetails = () => (
  <SkipLink to="details" style={{ left: 0, top: 'calc(100% + 3px)' }}>
    Go to details
  </SkipLink>
);

const Detail = ({ tone, selected, children }: { tone: Tone; selected: boolean; children: ReactNode }) => (
  <Box
    component="span"
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: '.4rem',
      fontSize: '.94em',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      color: selected ? color.ink : tone === 'working' ? color.accent : color.light,
    }}
  >
    {tone === 'working' && <StatusIcon status="building" />}
    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {children}
    </Box>
  </Box>
);

/** One box. It fills the place that the layout gave it. */
export function Node({ name, detail, title, tone, selected = false, onPick, to, autoFocus = false }: Props) {
  const border = selected || tone === 'near' || tone === 'working' ? color.accent : color.edge;
  return (
    <>
      <Box
        component={onPick ? 'button' : to ? Link : 'div'}
        {...(to && { to })}
        {...(onPick && { type: 'button', onClick: onPick, 'aria-pressed': selected, autoFocus })}
        title={title ?? name}
        lang="en"
        sx={{
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          width: '100%',
          height: '100%',
          p: selected ? '0 .8125rem' : '0 .875rem',
          font: 'inherit',
          textDecoration: 'none',
          lineHeight: 1.4,
          textAlign: 'left',
          overflow: 'hidden',
          borderRadius: '3px',
          border: `${selected ? 2 : 1}px ${tone === 'waiting' ? 'dashed' : 'solid'} ${border}`,
          background: selected ? color.main : tone === 'waiting' ? color.ground : color.dark,
          color: tone === 'waiting' ? color.light : color.ink,
          ...((onPick || to) && {
            cursor: 'pointer',
            '&:not([aria-pressed="true"]):hover': { borderColor: color.light },
          }),
        }}
      >
        <Box
          component="span"
          sx={{ fontWeight: 700, ...clamp(2), overflowWrap: 'break-word', hyphens: 'auto' }}
        >
          {name}
        </Box>
        <Detail tone={tone} selected={selected}>
          {detail}
        </Detail>
      </Box>
      {selected && onPick && <GoToDetails />}
    </>
  );
}
