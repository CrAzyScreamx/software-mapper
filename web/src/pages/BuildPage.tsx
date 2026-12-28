import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import type { Build } from 'shared/api';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading, PageState } from '../components/PageState.tsx';
import { Problem } from '../components/Problem.tsx';
import { StatusIcon } from '../components/StatusIcon.tsx';
import { buildText, isRunning } from '../features/build/buildText.ts';
import { ComponentsMap } from '../features/map/ComponentsMap.tsx';
import { useAction } from '../hooks/useAction.ts';
import { useApi } from '../hooks/useApi.ts';
import { useRepository } from '../hooks/useShell.ts';
import { api } from '../lib/api.ts';
import { color } from '../lib/palette.ts';
import { apiPath, paths } from '../lib/paths.ts';

/** After a stop, the parts already being explained are still finished. */
const isEnding = ({ map }: Build) => map.components.some(({ state }) => state === 'explaining');

export function BuildPage() {
  const { repositoryId, repository, reloadRepositories } = useRepository();
  const path = apiPath(repositoryId, '/build');
  const {
    data: build,
    error,
    reload,
    setData,
  } = useApi<Build>(path, (now) => (isRunning(now) || isEnding(now) ? 2_000 : null));
  const action = useAction();
  const state = build?.state;
  useEffect(() => {
    // The sidebar shows the same state, and Map appears there once the build is done.
    if (state) reloadRepositories();
  }, [state, reloadRepositories]);
  // The server marks the build done a moment before the map can be opened.
  const mapReady = !!repository?.mappedAt;
  useEffect(() => {
    if (state !== 'done' || mapReady) return;
    const timer = setTimeout(reloadRepositories, 500);
    return () => {
      clearTimeout(timer);
    };
    // `repository` is a new object after every read, so this repeats until the map is there.
  }, [state, mapReady, repository, reloadRepositories]);

  const name = repository?.name ?? 'Build';
  if (!build)
    return (
      <>
        <PageHeader title={name} />
        {error ? <LoadFailed title="The build didn’t load" error={error} onRetry={reload} /> : <Loading />}
      </>
    );
  const text = buildText(build);
  const change = (what: 'stop' | 'continue') => () => {
    action.run(async () => {
      setData(await api.post<Build>(`${path}/${what}`));
    });
  };
  const problem = action.error || build.error || (error ? `${error} Trying again.` : '');
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <PageHeader title={name}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: '.45rem',
            minWidth: 0,
            color: color.light,
            whiteSpace: 'nowrap',
          }}
        >
          <StatusIcon status={text.icon} silent />
          <Box component="span" sx={{ color: color.ink }}>
            {text.title}
          </Box>
          <Box
            component="span"
            title={text.detail}
            sx={{ ml: '.5rem', overflow: 'hidden', textOverflow: 'ellipsis' }}
          >
            {text.detail}
          </Box>
        </Box>
        <Box sx={{ ml: 'auto', flex: 'none' }}>
          {isRunning(build) ? (
            <Button variant="outlined" disabled={action.busy} onClick={change('stop')}>
              Stop build
            </Button>
          ) : state === 'done' ? (
            <Button variant="contained" component={Link} to={paths.map(repositoryId)} disabled={!mapReady}>
              Open map
            </Button>
          ) : (
            <Button variant="contained" disabled={action.busy} onClick={change('continue')}>
              Continue build
            </Button>
          )}
        </Box>
      </PageHeader>
      <Box
        role="progressbar"
        aria-label="Build progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(build.percent)}
        sx={{ flex: 'none', height: '2px', mt: '-1px', background: color.rule }}
      >
        <Box
          sx={{ height: '100%', background: state === 'done' ? color.light : color.accent }}
          style={{ width: `${Math.min(100, build.percent)}%` }}
        />
      </Box>
      {problem && (
        <Box sx={{ p: '.4rem 1.4rem 0' }}>
          <Problem>{problem}</Problem>
        </Box>
      )}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        {build.map.components.length > 0 ? (
          <ComponentsMap map={build.map} />
        ) : (
          <PageState title={isRunning(build) ? 'The map fills in here' : 'Nothing is mapped yet'}>
            {isRunning(build)
              ? 'Systems and components appear as soon as the code is read and grouped. You can leave this page.'
              : 'The build ended before any part was finished.'}
          </PageState>
        )}
      </Box>
    </Box>
  );
}
