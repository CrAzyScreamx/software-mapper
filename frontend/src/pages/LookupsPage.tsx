import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { CodeMap, Lookup } from 'shared/api';
import { Drawer } from '../components/Drawer.tsx';
import { LoadFailed, Loading, PageState, RepositoryNotFound } from '../components/PageState.tsx';
import { RepositoryHeader } from '../components/RepositoryHeader.tsx';
import { Segments } from '../components/Segments.tsx';
import { Answer } from '../features/lookups/Answer.tsx';
import { LookupRow } from '../features/lookups/LookupRow.tsx';
import { useApi } from '../hooks/useApi.ts';
import { useRepository, versionOf } from '../hooks/useShell.ts';
import { apiPath } from '../lib/paths.ts';

export function LookupsPage() {
  const { repositoryId, repository } = useRepository();
  const { data, error, reload } = useApi<Lookup[]>(apiPath(repositoryId, '/lookups'), () => 30_000);
  const { data: map } = useApi<CodeMap>(apiPath(repositoryId, '/map'), undefined, versionOf(repository));
  const [search, setSearch] = useSearchParams();
  const show = search.get('show') === 'unanswered' ? 'unanswered' : 'all';
  const listed = data?.filter(({ answer }) => show === 'all' || !answer) ?? [];
  const open = listed.find(({ id }) => id === search.get('lookup'));
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);
  const go = (next: { show?: string; lookup?: string }) => {
    setSearch({ show, ...next }, { replace: true });
  };
  if (!repository) return <RepositoryNotFound />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <RepositoryHeader repository={repository} on="lookups" />
      {!data &&
        (error ? <LoadFailed title="Lookups didn’t load" error={error} onRetry={reload} /> : <Loading />)}
      {data?.length === 0 && (
        <PageState
          title="No lookups yet"
          action={
            <Button
              variant="contained"
              component={Link}
              to={`/settings?repository=${encodeURIComponent(repositoryId)}#agents`}
            >
              Connect an agent
            </Button>
          }
        >
          When a coding agent asks about {repository.name}, the question and the answer it got appear here.
        </PageState>
      )}
      {data && data.length > 0 && (
        <Drawer
          open={!!open}
          onClose={() => {
            go({});
          }}
          label="Answer"
          width="46.75rem"
          content={last && <Answer key={last.id} repositoryId={repositoryId} lookup={last} map={map} />}
        >
          <Box sx={{ p: '0 1.25rem .875rem' }}>
            <Segments
              label="Show"
              value={show}
              options={{ all: 'All', unanswered: 'No answer' }}
              onChange={(value) => {
                go({ show: value });
              }}
            />
          </Box>
          {listed.length === 0 && (
            <PageState title="Every question got an answer">
              Questions that the map couldn’t answer appear here.
            </PageState>
          )}
          <Box component="section" aria-label="Questions">
            {listed.map((lookup) => (
              <LookupRow
                key={lookup.id}
                lookup={lookup}
                open={lookup === open}
                onClick={() => {
                  go(lookup === open ? {} : { lookup: lookup.id });
                }}
              />
            ))}
          </Box>
        </Drawer>
      )}
    </Box>
  );
}
