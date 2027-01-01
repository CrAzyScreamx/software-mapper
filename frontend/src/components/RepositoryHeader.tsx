import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import type { Repository } from 'shared/api';
import { count } from '../lib/format.ts';
import { color } from '../lib/palette.ts';
import { repositoryTabs } from '../lib/paths.ts';
import { statusColor, statusText } from '../lib/status.ts';
import { PageHeader } from './PageHeader.tsx';
import { Status } from './Status.tsx';

type Props = { repository: Repository; on: 'map' | 'lookups'; action?: ReactNode };

export const RepositoryHeader = ({ repository, on, action }: Props) => (
  <PageHeader title={repository.name} tabs={repositoryTabs(repository.id, on)} action={action}>
    <Status status={repository.status} color={statusColor[repository.status]}>
      {statusText(repository)}
    </Status>
    {repository.size && (
      <Box component="span" sx={{ color: color.light, whiteSpace: 'nowrap' }}>
        {count(repository.size.lines, 'line')}
      </Box>
    )}
  </PageHeader>
);
