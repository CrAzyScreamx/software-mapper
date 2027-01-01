import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { color } from '../../lib/palette.ts';

export const Note = ({ children }: { children: ReactNode }) => (
  <Typography sx={{ mb: '1rem', maxWidth: '70ch', color: color.light }}>{children}</Typography>
);

/** What a tab says first: how things are now. */
export const Lead = ({ children }: { children: ReactNode }) => (
  <Typography sx={{ fontSize: '1.125rem', fontWeight: 600 }}>{children}</Typography>
);
