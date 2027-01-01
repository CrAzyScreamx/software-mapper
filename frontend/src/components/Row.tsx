import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import type { SxProps } from '@mui/material/styles';
import type { ReactNode } from 'react';
import { color } from '../lib/palette.ts';
import { Icon } from './Icon.tsx';

type Props = { open: boolean; onClick: () => void; sx?: SxProps; children: ReactNode };

/** A row of a list that opens a drawer. */
export const Row = ({ open, onClick, sx = {}, children }: Props) => (
  <ButtonBase
    aria-expanded={open}
    onClick={onClick}
    sx={[
      {
        display: 'grid',
        width: '100%',
        p: '0 1.25rem',
        textAlign: 'left',
        borderBottom: `1px solid ${color.rule}`,
        ...(open
          ? { background: color.main, borderColor: color.main, fontWeight: 600 }
          : { '&:hover': { background: color.dark } }),
        '&:focus-visible': { outlineOffset: '-3px' },
      },
      sx as Record<string, unknown>,
    ]}
  >
    {children}
    <Box component="span" sx={{ display: 'flex', color: open ? color.ink : color.light }}>
      <Icon shape={open ? 'left' : 'right'} />
    </Box>
  </ButtonBase>
);
