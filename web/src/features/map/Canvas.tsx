import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import { useSize, type Size } from '../../hooks/useSize.ts';
import { moveFocus } from './Node.tsx';

type Props = { label?: string; children: (size: Size) => { height: number; content: ReactNode } };

/** The scrolling area of a map. Draws once the space is known. */
export function Canvas({ label, children }: Props) {
  const [ref, size] = useSize();
  const drawn = size && size.width > 0 ? children(size) : null;
  return (
    <Box
      ref={ref}
      {...(label && { role: 'group', 'aria-label': label })}
      onKeyDown={moveFocus}
      sx={{ height: '100%', boxSizing: 'border-box', overflow: 'auto', p: '1.4rem' }}
    >
      {drawn && (
        <Box sx={{ position: 'relative' }} style={{ height: drawn.height }}>
          {drawn.content}
        </Box>
      )}
    </Box>
  );
}
