import Box from '@mui/material/Box';
import type { RepositoryStatus } from 'shared/api';
import { StatusIcon } from './StatusIcon.tsx';

type Props = { status: RepositoryStatus; color: string; children: string };

export const Status = ({ status, color, children }: Props) => (
  <Box
    component="span"
    sx={{ display: 'flex', alignItems: 'center', gap: '.5rem', minWidth: 0, whiteSpace: 'nowrap' }}
    style={{ color }}
  >
    <StatusIcon status={status} />
    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {children}
    </Box>
  </Box>
);
