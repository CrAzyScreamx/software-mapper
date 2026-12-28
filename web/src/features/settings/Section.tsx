import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { color } from '../../lib/palette.ts';

type Props = { id: string; title: string; children: ReactNode };

export const Section = ({ id, title, children }: Props) => (
  <Box
    component="section"
    id={id}
    aria-labelledby={`${id}-title`}
    sx={{
      display: 'grid',
      gridTemplateColumns: '11rem minmax(0, 1fr)',
      gap: '2rem',
      p: '1.8rem 0',
      '& + &': { borderTop: `1px solid ${color.rule}` },
    }}
  >
    <Typography variant="h3" component="h2" id={`${id}-title`}>
      {title}
    </Typography>
    <div>{children}</div>
  </Box>
);

export const Note = ({ children }: { children: ReactNode }) => (
  <Typography sx={{ mb: '1rem', maxWidth: '60ch', color: color.light }}>{children}</Typography>
);
