import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import { color } from '../lib/palette.ts';

/** One line at the bottom of a page for what just happened. */
export const StatusLine = ({ children }: { children?: ReactNode }) => (
  <Box
    role="status"
    sx={{
      flex: 'none',
      p: '0 1.4rem',
      height: '2.2rem',
      lineHeight: '2.2rem',
      color: color.light,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    }}
  >
    {children}
  </Box>
);
