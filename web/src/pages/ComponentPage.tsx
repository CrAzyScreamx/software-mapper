import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import type { ComponentDetail, FileDetail } from 'shared/api';
import { Code } from '../components/Code.tsx';
import { Connections, Fact } from '../components/Connections.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading, RepositoryNotFound } from '../components/PageState.tsx';
import { ExplanationPanel } from '../features/component/ExplanationPanel.tsx';
import { useApi } from '../hooks/useApi.ts';
import { useRepository, versionOf } from '../hooks/useShell.ts';
import { count, number, shortNames } from '../lib/format.ts';
import { color } from '../lib/palette.ts';
import { apiPath, paths } from '../lib/paths.ts';
import { mono } from '../theme.ts';

const FIRST_FILES = 20;
/** For what appears in place of the button that was just used. */
const focus = (element: HTMLElement | null) => element?.focus();

function Files({ files }: { files: FileDetail[] }) {
  const [showAll, setShowAll] = useState(false);
  const names = shortNames(files.map(({ path }) => path));
  if (files.length === 0)
    return <Typography sx={{ color: color.light }}>This component has no files.</Typography>;
  return (
    <>
      {(showAll ? files : files.slice(0, FIRST_FILES)).map((file, i) => (
        <Box component="section" key={file.id} sx={{ mb: '1.8rem' }}>
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '1rem' }}>
            <Typography
              component="h2"
              title={file.path}
              {...(showAll && i === FIRST_FILES && { tabIndex: -1, ref: focus })}
              sx={{ fontFamily: mono, fontSize: '1rem', minWidth: 0, overflowWrap: 'anywhere' }}
            >
              {names[i]}
            </Typography>
            <Box component="span" sx={{ ml: 'auto', flex: 'none', color: color.light }}>
              {number(file.lines)} lines
            </Box>
          </Box>
          <Typography sx={{ mt: '.2rem', color: color.light, overflowWrap: 'anywhere' }}>
            {file.explanation}
          </Typography>
          {file.snippet && <Code snippet={file.snippet} sx={{ mt: '.6rem' }} />}
        </Box>
      ))}
      {!showAll && files.length > FIRST_FILES && (
        <Button
          variant="outlined"
          onClick={() => {
            setShowAll(true);
          }}
        >
          Show all {number(files.length)} files
        </Button>
      )}
    </>
  );
}

export function ComponentPage() {
  const { repositoryId, repository } = useRepository();
  const { componentId = '' } = useParams();
  const path = apiPath(repositoryId, `/components/${encodeURIComponent(componentId)}`);
  const { data, error, reload, setData } = useApi<ComponentDetail>(path, undefined, versionOf(repository));
  if (!repository) return <RepositoryNotFound />;
  if (!data)
    return (
      <>
        <PageHeader title={repository.name} />
        {error ? (
          <LoadFailed title="The component didn’t load" error={error} onRetry={reload} />
        ) : (
          <Loading />
        )}
      </>
    );
  const target = ({ id, name }: { id: string; name: string }) => ({
    key: id,
    name,
    to: paths.component(repositoryId, id),
  });
  const crumb = {
    color: color.light,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    '&:hover': { color: color.ink },
  };
  const showOnMap = paths.map(repositoryId, { level: 'components', component: data.id });
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <PageHeader
        title={data.name}
        heading={
          <Box
            component="nav"
            aria-label="Where you are"
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: '.5rem',
              minWidth: 0,
              color: color.mute,
              whiteSpace: 'nowrap',
              fontSize: '1.15rem',
            }}
          >
            <Link
              component={RouterLink}
              to={paths.map(repositoryId, { level: 'systems', component: data.id })}
              sx={crumb}
            >
              {repository.name}
            </Link>
            <span aria-hidden="true">/</span>
            <Link component={RouterLink} to={showOnMap} sx={crumb}>
              {data.system.name}
            </Link>
            <span aria-hidden="true">/</span>
            <Typography variant="h1" noWrap title={data.name} sx={{ color: color.ink }}>
              {data.name}
            </Typography>
          </Box>
        }
      >
        <Button variant="outlined" component={RouterLink} to={showOnMap} sx={{ ml: 'auto' }}>
          {repository.mappedAt ? 'Show on map' : 'Show build'}
        </Button>
      </PageHeader>
      <Box
        sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 5fr) minmax(0, 6fr)' }}
      >
        <Box sx={{ overflow: 'auto', p: '1.8rem 2rem 2rem 1.4rem' }}>
          <ExplanationPanel
            key={data.id}
            path={`${path}/explanation`}
            explanation={data.explanation}
            gone={data.files.length === 0}
            onChange={(explanation) => {
              setData((old) => ({ ...old, explanation }));
            }}
          />
          <Box sx={{ mt: '1.8rem', pt: '1rem', borderTop: `1px solid ${color.rule}` }}>
            <Connections width="6rem" uses={data.uses.map(target)} usedBy={data.usedBy.map(target)} />
            {data.outside.length > 0 && (
              <Fact label="Outside" width="6rem">
                {data.outside.join(', ')}
              </Fact>
            )}
            <Fact label="Size" width="6rem">
              {number(data.lines)} lines in {count(data.files.length, 'file')}
            </Fact>
          </Box>
        </Box>
        <Box
          sx={{
            overflow: 'auto',
            p: '1.8rem 1.4rem 2rem',
            borderLeft: `1px solid ${color.rule}`,
            background: color.zone,
          }}
        >
          <Files key={data.id} files={data.files} />
        </Box>
      </Box>
    </Box>
  );
}
