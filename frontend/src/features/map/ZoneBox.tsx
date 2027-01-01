import Box from '@mui/material/Box';
import { color } from '../../lib/palette.ts';

export const ZoneBox = ({ name }: { name: string }) => (
  <Box
    title={name}
    sx={{
      boxSizing: 'border-box',
      height: '100%',
      p: '.65rem 1rem 0',
      border: `1px solid ${color.rule}`,
      borderRadius: '3px',
      background: color.ground,
      fontWeight: 700,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    }}
  >
    {name}
  </Box>
);
