import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import { Link as RouterLink, useParams } from 'react-router-dom';
import type { ComponentDetail } from 'shared/api';
import { Connections, Fact } from '../components/Connections.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading, RepositoryNotFound } from '../components/PageState.tsx';
import { ExplanationPanel } from '../features/component/ExplanationPanel.tsx';
import { Files } from '../features/component/Files.tsx';
import { useApi } from '../hooks/useApi.ts';
import { useRepository, versionOf } from '../hooks/useShell.ts';
import { count, number } from '../lib/format.ts';
import { color } from '../lib/palette.ts';
import { apiPath, paths } from '../lib/paths.ts';

export function ComponentPage() {
  const { repositoryId, repository } = useRepository();
  const { componentId = '' } = useParams();
  const path = apiPath(repositoryId, `/components/${encodeURIComponent(componentId)}`);
  const version = versionOf(repository);
  const { data, error, reload, setData } = useApi<ComponentDetail>(path, undefined, version);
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
            gone={data.fileCount === 0}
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
              {number(data.lines)} lines in {count(data.fileCount, 'file')}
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
          <Files
            key={data.id}
            path={`${path}/files`}
            first={data.files}
            count={data.fileCount}
            version={version}
          />
        </Box>
      </Box>
    </Box>
  );
}
