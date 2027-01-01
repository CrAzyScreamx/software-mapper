import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { color } from '../lib/palette.ts';

type Props = {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** False inside a panel that has its own space. */ inset?: boolean;
};

/** What a page says when it has nothing to show. */
export function PageState({ title, children, action, inset = true }: Props) {
  return (
    <Box sx={{ p: inset ? '2.5rem 2rem' : 0, maxWidth: '34rem' }}>
      <Typography variant="h2" sx={{ mb: '.4rem' }}>
        {title}
      </Typography>
      <Typography sx={{ mb: '1.2rem', color: color.light, overflowWrap: 'anywhere' }}>{children}</Typography>
      {action}
    </Box>
  );
}

export const Loading = ({
  children = 'Loading…',
  inset = true,
}: {
  children?: ReactNode;
  inset?: boolean;
}) => (
  <Typography role="status" sx={{ p: inset ? '2rem' : 0, color: color.light }}>
    {children}
  </Typography>
);

export const LoadFailed = ({
  title,
  error,
  onRetry,
  inset = true,
}: {
  title: string;
  error: string;
  onRetry: () => void;
  inset?: boolean;
}) => (
  <Box role="alert">
    <PageState
      title={title}
      inset={inset}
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
