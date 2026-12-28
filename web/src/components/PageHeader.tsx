import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { color } from '../lib/palette.ts';

type Props = { title: string; children?: ReactNode; heading?: ReactNode };

export function PageHeader({ title, heading, children }: Props) {
  return (
    <Box
      component="header"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: '1rem',
        flex: 'none',
        height: '3.7rem',
        boxSizing: 'border-box',
        p: '0 1.4rem',
        borderBottom: `1px solid ${color.rule}`,
      }}
    >
      <title>{`${title} · Software Mapper`}</title>
      {heading ?? (
        <Typography variant="h1" noWrap title={title}>
          {title}
        </Typography>
      )}
      {children}
    </Box>
  );
}
