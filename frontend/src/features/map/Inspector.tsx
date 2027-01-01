import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { ReactNode, Ref } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import type { CodeMap, Component, ComponentDetail, FilePage } from 'shared/api';
import { Code } from '../../components/Code.tsx';
import { Connections, Fact, type Target } from '../../components/Connections.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useApi } from '../../hooks/useApi.ts';
import { versionOf } from '../../hooks/useShell.ts';
import { count, fileName, number, paragraphs } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { apiPath, paths } from '../../lib/paths.ts';
import { mono } from '../../theme.ts';
import { linksOf, systemLinks } from './links.ts';

type HeadingRef = Ref<HTMLHeadingElement>;
type HeadingProps = { at: HeadingRef; name: string; detail: string; code?: boolean };
const Heading = ({ at, name, detail, code = false }: HeadingProps) => (
  <>
    <Typography
      ref={at}
      id="details"
      tabIndex={-1}
      variant="h2"
      sx={{ mb: '.1rem', overflowWrap: 'anywhere' }}
    >
      {name}
    </Typography>
    <Box
      sx={{
        color: color.light,
        overflowWrap: 'anywhere',
        ...(code && { fontFamily: mono, fontSize: '.93rem' }),
      }}
    >
      {detail}
    </Box>
  </>
);
const FIRST_OUTSIDE = 10;

const Text = ({ children }: { children: ReactNode }) => (
  <Typography sx={{ m: '1rem 0 1.125rem', overflowWrap: 'anywhere' }}>{children}</Typography>
);
const Buttons = ({ children }: { children: ReactNode }) => (
  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '.75rem', mt: '1.5rem' }}>{children}</Box>
);
const Go = ({ to, children }: { to: string; children: string }) => (
  <Button variant="outlined" component={RouterLink} to={to}>
    {children}
  </Button>
);

type SystemProps = { heading: HeadingRef; map: CodeMap; systemId: string };

export function SystemInspector({ heading, map, systemId }: SystemProps) {
  const repositoryId = map.repository.id;
  const system = map.systems.find(({ id }) => id === systemId);
  if (!system) return null;
  const inside = (id: string) => map.components.filter((component) => component.systemId === id);
  const mine = inside(systemId);
  const { uses, usedBy } = linksOf(systemLinks(map), systemId);
  const target = (id: string): Target => ({
    key: id,
    name: map.systems.find((other) => other.id === id)?.name ?? '',
    to: paths.map(repositoryId, { level: 'systems', component: inside(id)[0]?.id }),
  });
  return (
    <>
      <Heading
        at={heading}
        name={system.name}
        detail={`${count(mine.length, 'component')}, ${number(mine.reduce((sum, { lines }) => sum + lines, 0))} lines`}
      />
      <Text>{system.explanation}</Text>
      <Connections uses={uses.map(target)} usedBy={usedBy.map(target)} />
      <Buttons>
        <Go to={paths.map(repositoryId, { level: 'components', component: mine[0]?.id })}>Show components</Go>
      </Buttons>
    </>
  );
}

type Props = {
  heading: HeadingRef;
  map: CodeMap;
  component: Component;
  level: 'components' | 'files';
  fileId: string | null;
};

export function ComponentInspector({ heading, map, component, level, fileId }: Props) {
  const repositoryId = map.repository.id;
  const address = apiPath(repositoryId, `/components/${encodeURIComponent(component.id)}`);
  const {
    data: detail,
    error,
    reload,
  } = useApi<ComponentDetail>(address, undefined, `${versionOf(map.repository)} ${component.state}`);
  // The component brings only its first files.
  const listed = level === 'files' ? map.files.find(({ id }) => id === fileId) : undefined;
  const beyond = listed && detail && !detail.files.some(({ id }) => id === fileId);
  const page = useApi<FilePage>(
    beyond ? `${address}/files?q=${encodeURIComponent(listed.path)}` : null,
    undefined,
    versionOf(map.repository),
  );
  const failure = error ?? page.error;
  const readMore = <Go to={paths.component(repositoryId, component.id)}>Read more</Go>;
  const waiting = failure ? (
    <>
      <Problem>{failure}</Problem>
      <Button onClick={error ? reload : page.reload}>Try again</Button>
    </>
  ) : (
    <Text>Loading…</Text>
  );

  if (level === 'files') {
    if (!listed) return <Heading at={heading} name={component.name} detail="This component has no files." />;
    const shown = beyond ? page.data?.files : detail?.files;
    const file = shown?.find(({ id }) => id === fileId);
    return (
      <>
        <Heading
          at={heading}
          code
          name={fileName(listed.path)}
          detail={file?.snippet ? `${listed.path}:${file.snippet.startLine}` : listed.path}
        />
        {shown ? <Text>{file?.explanation || 'This file has no explanation of its own.'}</Text> : waiting}
        <Fact label="Part of">
          <Link
            component={RouterLink}
            to={paths.map(repositoryId, { level: 'components', component: component.id })}
          >
            {component.name}
          </Link>
        </Fact>
        <Fact label="Lines">{number(listed.lines)}</Fact>
        <Buttons>{readMore}</Buttons>
        {file?.snippet && <Code snippet={file.snippet} sx={{ mt: '1.5rem' }} />}
      </>
    );
  }

  const main = detail?.files[0];
  const systemName = map.systems.find(({ id }) => id === component.systemId)?.name ?? '';
  const { uses, usedBy } = linksOf(map.links, component.id);
  const target = (id: string): Target => ({
    key: id,
    name: map.components.find((other) => other.id === id)?.name ?? '',
    to: paths.map(repositoryId, { level: 'components', component: id }),
  });
  return (
    <>
      <Heading
        at={heading}
        name={component.name}
        detail={`${systemName}, ${number(component.lines)} lines`}
      />
      {detail ? <Text>{paragraphs(detail.explanation.text)[0] ?? 'Not explained yet.'}</Text> : waiting}
      <Connections uses={uses.map(target)} usedBy={usedBy.map(target)} />
      {main && (
        <Fact label="Main file">
          <Box component="span" sx={{ fontFamily: mono, fontSize: '.94em' }}>
            {main.snippet ? `${main.path}:${main.snippet.startLine}` : main.path}
          </Box>
        </Fact>
      )}
      {detail && detail.outside.length > 0 && (
        <Fact label="Outside">
          {detail.outside.slice(0, FIRST_OUTSIDE).join(', ')}
          {detail.outside.length > FIRST_OUTSIDE && ` and ${detail.outside.length - FIRST_OUTSIDE} more`}
        </Fact>
      )}
      <Buttons>
        <Go to={paths.map(repositoryId, { level: 'files', component: component.id })}>Show files</Go>
        {readMore}
      </Buttons>
    </>
  );
}
