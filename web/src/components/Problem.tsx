import Typography from '@mui/material/Typography';
import { color } from '../lib/palette.ts';

export const Problem = ({ id, children }: { id?: string; children: string }) =>
  children ? (
    <Typography id={id} role="alert" sx={{ mt: '.4rem', color: color.trouble, overflowWrap: 'anywhere' }}>
      {children}
    </Typography>
  ) : null;
