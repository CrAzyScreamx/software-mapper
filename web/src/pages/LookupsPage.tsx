import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { CodeMap, Lookup } from 'shared/api';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading, PageState, RepositoryNotFound } from '../components/PageState.tsx';
import { Segments } from '../components/Segments.tsx';
import { Answer } from '../features/lookups/Answer.tsx';
import { useApi } from '../hooks/useApi.ts';
import { useRepository, versionOf } from '../hooks/useShell.ts';
import { ago } from '../lib/format.ts';
import { color } from '../lib/palette.ts';
import { apiPath } from '../lib/paths.ts';

export function LookupsPage() {
  const { repositoryId, repository } = useRepository();
  const { data, error, reload } = useApi<Lookup[]>(apiPath(repositoryId, '/lookups'), () => 30_000);
  const { data: map } = useApi<CodeMap>(apiPath(repositoryId, '/map'), undefined, versionOf(repository));
  const [search, setSearch] = useSearchParams();
  const show = search.get('show') === 'unanswered' ? 'unanswered' : 'all';
  const listed = data?.filter(({ answer }) => show === 'all' || !answer) ?? [];
  // New lookups arrive above the one being read, which stays open.
  const [shown, setShown] = useState('');
  const wanted = search.get('lookup') ?? shown;
  const selected = listed.find(({ id }) => id === wanted) ?? listed[0];
  if (selected && selected.id !== shown) setShown(selected.id);
  const go = (next: { show?: string; lookup?: string }) => {
    setSearch({ show, ...next }, { replace: true });
  };
  if (!repository) return <RepositoryNotFound />;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <PageHeader title="Lookups">
        {data && data.length > 0 && (
          <Segments
            label="Show"
            value={show}
            options={{ all: 'All', unanswered: 'No answer' }}
            onChange={(value) => {
              go({ show: value });
            }}
          />
        )}
      </PageHeader>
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
      {data && data.length > 0 && !selected && (
        <PageState title="Every question got an answer">
          Questions that the map couldn’t answer appear here.
        </PageState>
      )}
      {selected && (
        <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '25rem minmax(0, 1fr)' }}>
          <Box
            component="section"
            aria-label="Questions"
            sx={{ overflow: 'auto', p: '.7rem .6rem', borderRight: `1px solid ${color.rule}` }}
          >
            {listed.map((lookup) => (
              <ButtonBase
                key={lookup.id}
                aria-pressed={lookup === selected}
                onClick={() => {
                  go({ lookup: lookup.id });
                }}
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'stretch',
                  gap: '.15rem',
                  width: '100%',
                  p: '.6rem .8rem',
                  borderRadius: '6px',
                  textAlign: 'left',
                  background: lookup === selected ? color.raise : 'none',
                  '&:hover': { background: color.raise },
                }}
              >
                <Box component="span" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {lookup.question}
                </Box>
                <Box
                  component="span"
                  sx={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', color: color.light }}
                >
                  <Box
                    component="span"
                    sx={{
                      minWidth: 0,
                      overflowWrap: 'anywhere',
                      ...(!lookup.answer && { color: color.accent }),
                    }}
                  >
                    {lookup.answer?.name ?? 'No answer'}
                  </Box>
                  <Box component="span" sx={{ flex: 'none' }}>
                    {ago(lookup.askedAt)}
                  </Box>
                </Box>
              </ButtonBase>
            ))}
          </Box>
          <Answer key={selected.id} repositoryId={repositoryId} lookup={selected} map={map} />
        </Box>
      )}
    </Box>
  );
}
