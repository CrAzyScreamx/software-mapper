import Box from '@mui/material/Box';
import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import type { Repository } from 'shared/api';
import { LoadFailed, Loading } from '../components/PageState.tsx';
import { Sidebar } from '../components/Sidebar.tsx';
import { SkipLink } from '../components/SkipLink.tsx';
import { useApi } from '../hooks/useApi.ts';
import type { ShellContext } from '../hooks/useShell.ts';

// An update keeps the status 'stale' until it ends.
const nextRead = (repositories: Repository[]) =>
  repositories.some(({ status }) => status === 'building' || status === 'stale') ? 3_000 : 15_000;

export function Shell() {
  const { data: repositories, error, reload } = useApi<Repository[]>('/repositories', nextRead);
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const shownPath = useRef(pathname);
  useEffect(() => {
    // Keyboard and screen reader users continue from the new page, not from the link they left.
    if (shownPath.current !== pathname) main.current?.focus();
    shownPath.current = pathname;
  }, [pathname]);
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '17rem minmax(0, 1fr)', minHeight: '100vh' }}>
      <SkipLink to="main" style={{ left: '.6rem', top: '.6rem' }}>
        Skip to content
      </SkipLink>
      <Sidebar repositories={repositories ?? []} />
      <Box
        component="main"
        ref={main}
        id="main"
        tabIndex={-1}
        sx={{ minWidth: 0, '&:focus-visible': { outline: 'none' } }}
      >
        {repositories ? (
          <Outlet context={{ repositories, reloadRepositories: reload } satisfies ShellContext} />
        ) : error ? (
          <LoadFailed title="Repositories didn’t load" error={error} onRetry={reload} />
        ) : (
          <Loading />
        )}
      </Box>
    </Box>
  );
}
