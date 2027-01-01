import Box from '@mui/material/Box';
import { color } from '../lib/palette.ts';

export const Meter = ({ label, percent }: { label: string; percent: number }) => (
  <Box
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.floor(percent)}
    sx={{ height: '.625rem', borderRadius: '.3125rem', background: color.rule, overflow: 'hidden' }}
  >
    <Box sx={{ height: '100%', background: color.accent }} style={{ width: `${Math.min(100, percent)}%` }} />
  </Box>
);
