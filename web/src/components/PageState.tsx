import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { color } from '../lib/palette.ts';

type Props = { title: string; children?: ReactNode; action?: ReactNode };

/** What a page says when it has nothing to show. */
export function PageState({ title, children, action }: Props) {
  return (
    <Box sx={{ p: '4rem 1.4rem', maxWidth: '34rem' }}>
      <Typography variant="h2" sx={{ mb: '.4rem' }}>
        {title}
      </Typography>
      <Typography sx={{ mb: '1.2rem', color: color.light, overflowWrap: 'anywhere' }}>{children}</Typography>
      {action}
    </Box>
  );
}

export const Loading = ({ children = 'Loading…' }: { children?: ReactNode }) => (
  <Typography role="status" sx={{ p: '1.8rem 1.4rem', color: color.light }}>
    {children}
  </Typography>
);

export const LoadFailed = ({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: string;
  onRetry: () => void;
}) => (
  <Box role="alert">
    <PageState
      title={title}
      action={
        <Button variant="outlined" onClick={onRetry}>
          Try again
        </Button>
      }
    >
      {error}
    </PageState>
  </Box>
);

export const RepositoryNotFound = () => (
  <PageState title="Repository not found">
    It may have been deleted. Choose another one on the left.
  </PageState>
);
