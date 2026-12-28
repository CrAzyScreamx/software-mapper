import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import { useRef, useState } from 'react';
import { Link as RouterLink, Navigate, useSearchParams } from 'react-router-dom';
import type { CodeMap, Repository } from 'shared/api';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading, PageState, RepositoryNotFound } from '../components/PageState.tsx';
import { Segments } from '../components/Segments.tsx';
import { StatusLine } from '../components/StatusLine.tsx';
import { AskBox } from '../features/map/AskBox.tsx';
import { ComponentsMap } from '../features/map/ComponentsMap.tsx';
import { FilesMap } from '../features/map/FilesMap.tsx';
import { ComponentInspector, SystemInspector } from '../features/map/Inspector.tsx';
import { mostConnected } from '../features/map/links.ts';
import { SystemsMap } from '../features/map/SystemsMap.tsx';
import { useApi } from '../hooks/useApi.ts';
import { useJustEnded } from '../hooks/useJustEnded.ts';
import { useKeepFocus } from '../hooks/useKeepFocus.ts';
import { useRepository, versionOf } from '../hooks/useShell.ts';
import { color } from '../lib/palette.ts';
import { apiPath, paths, type Level } from '../lib/paths.ts';
import { sure } from '../lib/sure.ts';

const levels: Record<Level, string> = { systems: 'Systems', components: 'Components', files: 'Files' };
const news: Partial<Record<Repository['status'], string>> = {
  building: 'This map is being updated.',
  stale: 'The code changed. This map is being updated.',
  stopped: 'The last update stopped before it was finished.',
  failed: 'The last update failed.',
};

/** While Claude explains, so that finished parts appear, also those that end just after a stop. */
const nextRead = (map: CodeMap) =>
  map.components.some(({ state }) => state === 'explaining') ? 3_000 : null;

export function MapPage() {
  const { repositoryId, repository } = useRepository();
  const justEnded = useJustEnded(repository?.status);
  const {
    data: map,
    error,
    reload,
  } = useApi<CodeMap>(
    repository?.mappedAt ? apiPath(repositoryId, '/map') : null,
    (now) => (justEnded ? nextRead(now) : null),
    versionOf(repository),
  );
  if (!repository) return <RepositoryNotFound />;
  if (!repository.mappedAt) return <Navigate replace to={paths.build(repositoryId)} />;
  if (map && map.components.length > 0)
    return <MapView key={repositoryId} map={map} repository={repository} />;
  return (
    <>
      <PageHeader title={repository.name} />
      {map ? (
        <PageState title="This map is empty">
          No TypeScript, JavaScript or Python code was found in this repository.
        </PageState>
      ) : error ? (
        <LoadFailed title="The map didn’t load" error={error} onRetry={reload} />
      ) : (
        <Loading />
      )}
    </>
  );
}

function MapView({ map, repository }: { map: CodeMap; repository: Repository }) {
  const [search, setSearch] = useSearchParams();
  const [note, setNote] = useState('');
  // Opened from a box on the map that is gone now, so focus moves to a box of the new one.
  const [opened, setOpened] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const wanted = search.get('level');
  const level: Level = wanted === 'systems' || wanted === 'files' ? wanted : 'components';
  const component =
    map.components.find(({ id }) => id === search.get('component')) ??
    sure(map.components.find(({ id }) => id === mostConnected(map)));
  const files = map.files.filter(({ componentId }) => componentId === component.id);
  const file = files.find(({ id }) => id === search.get('file')) ?? files[0];
  useKeepFocus(heading, `${level} ${component.id}`);

  const show = (view: { level?: Level; component?: string; file?: string | null }) => {
    const next = new URLSearchParams({
      level: view.level ?? level,
      component: view.component ?? component.id,
    });
    if (view.file) next.set('file', view.file);
    setSearch(next, { replace: true });
  };
  const pickSystem = (systemId: string) => {
    const first = map.components.find((candidate) => candidate.systemId === systemId);
    if (first) show({ component: first.id });
  };
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) clamp(24rem, 43.75vw - 16rem, 29rem)',
        height: '100vh',
      }}
    >
      <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', height: '100vh' }}>
        <PageHeader title={repository.name}>
          <Segments
            label="Map detail"
            value={level}
            options={levels}
            onChange={(next) => {
              setOpened('');
              show({ level: next });
            }}
          />
          <AskBox
            repositoryId={repository.id}
            onNote={setNote}
            onHit={(hit) => {
              setOpened('');
              show({
                level: hit.fileId ? 'files' : level === 'systems' ? 'components' : level,
                component: hit.componentId,
                file: hit.fileId,
              });
            }}
          />
        </PageHeader>
        <Box sx={{ flex: 1, minHeight: 0 }}>
          {level === 'systems' && <SystemsMap map={map} selected={component.systemId} onPick={pickSystem} />}
          {level === 'components' && (
            <ComponentsMap
              map={map}
              selected={component.id}
              onPick={(id) => {
                show({ component: id });
              }}
            />
          )}
          {level === 'files' && (
            <FilesMap
              key={component.id}
              map={map}
              component={component}
              selectedFile={file?.id ?? null}
              takeFocus={opened === component.id}
              onPickFile={(id) => {
                show({ file: id });
              }}
              onPickComponent={(id) => {
                setOpened(id);
                show({ component: id });
              }}
            />
          )}
        </Box>
        <StatusLine>
          {note ||
            (news[repository.status] && (
              <>
                {news[repository.status]}{' '}
                <Link component={RouterLink} to={paths.build(repository.id)}>
                  Show build
                </Link>
              </>
            ))}
        </StatusLine>
      </Box>
      <Box
        component="aside"
        aria-label="Selected part"
        sx={{
          boxSizing: 'border-box',
          height: '100vh',
          overflow: 'auto',
          p: '1.1rem 1.4rem',
          borderLeft: `1px solid ${color.rule}`,
          background: color.zone,
        }}
      >
        {level === 'systems' ? (
          <SystemInspector heading={heading} map={map} systemId={component.systemId} />
        ) : (
          <ComponentInspector
            heading={heading}
            map={map}
            component={component}
            level={level}
            fileId={file?.id ?? null}
          />
        )}
      </Box>
    </Box>
  );
}
