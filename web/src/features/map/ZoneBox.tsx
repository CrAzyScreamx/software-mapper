import Box from '@mui/material/Box';
import { color } from '../../lib/palette.ts';
import type { Zone } from './layout.ts';

type Props = { zone: Zone; name: string };

export function ZoneBox({ zone, name }: Props) {
  return (
    <Box
      sx={{ position: 'absolute', background: color.zone, borderRadius: '8px' }}
      style={{ left: zone.x, top: zone.y, width: zone.w, height: zone.h }}
    >
      <Box
        title={name}
        sx={{
          p: '.65rem .9rem 0',
          color: color.light,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {name}
      </Box>
    </Box>
  );
}
