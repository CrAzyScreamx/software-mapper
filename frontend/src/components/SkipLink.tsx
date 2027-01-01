import Link from '@mui/material/Link';
import type { CSSProperties } from 'react';
import { color } from '../lib/palette.ts';

type Props = { to: string; style: CSSProperties; children: string };

/** For the keyboard: shows only while it has focus, and moves focus to the element with the id `to`. */
export const SkipLink = ({ to, style, children }: Props) => (
  <Link
    href={`#${to}`}
    onClick={(event) => {
      event.preventDefault();
      document.getElementById(to)?.focus();
    }}
    sx={{
      position: 'absolute',
      zIndex: 1,
      p: '.2rem .8rem',
      borderRadius: '3px',
      background: color.raise,
      color: color.ink,
      whiteSpace: 'nowrap',
      '&:not(:focus)': { width: '1px', height: '1px', p: 0, overflow: 'hidden', clipPath: 'inset(50%)' },
    }}
    style={style}
  >
    {children}
  </Link>
);
