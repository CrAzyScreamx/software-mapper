import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { Link } from 'react-router-dom';
import type { CodeMap, Lookup, Place } from 'shared/api';
import { Code } from '../../components/Code.tsx';
import { Connections } from '../../components/Connections.tsx';
import { paragraphs } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { paths } from '../../lib/paths.ts';
import { mono } from '../../theme.ts';

type Props = { repositoryId: string; lookup: Lookup; map: CodeMap | undefined };

const Places = ({ title, places }: { title: string; places: Place[] | undefined }) =>
  places && (
    <Box sx={{ mt: '1.5rem' }}>
      <Box sx={{ color: color.light }}>{title}</Box>
      {places.map(({ path, startLine, endLine, name, code }) => (
        <Box
          key={`${path}:${startLine}-${endLine} ${name}`}
          sx={{ mt: '.4rem', fontFamily: mono, fontSize: '.93rem', overflowWrap: 'anywhere' }}
        >
          {path}:{startLine}
          {endLine > startLine && `-${endLine}`} {name}
          {code && `: ${code}`}
        </Box>
      ))}
    </Box>
  );

export function Answer({ repositoryId, lookup, map }: Props) {
  const { question, answer, closest } = lookup;
  // The component may be gone since the answer was given.
  const onMap = new Set(map?.components.map(({ id }) => id));
  const open = (id: string, name: string) =>
    onMap.has(id) ? (
      <Button
        variant="outlined"
        component={Link}
        to={paths.component(repositoryId, id)}
        sx={{ minWidth: 0, flex: '0 1 auto' }}
      >
        Open {name}
      </Button>
    ) : (
      map && <Box sx={{ color: color.light }}>{name} is no longer on the map.</Box>
    );
  /** The file the agent got first, unless it is the main one, which the component shows anyway. */
  const viewOf = (component: string, file: string | undefined) => {
    const files = map?.files.filter(({ componentId }) => componentId === component) ?? [];
    return file && files.findIndex(({ id }) => id === file) > 0
      ? { level: 'files' as const, component, file }
      : { level: 'components' as const, component };
  };
  const target = ({ id, name }: { id: string; name: string }) => ({
    key: id,
    name,
    to: onMap.has(id) ? paths.component(repositoryId, id) : undefined,
  });
  return (
    <>
      <Typography
        variant="h2"
        sx={{ mb: '1rem', fontSize: '1.5rem', lineHeight: 1.3, overflowWrap: 'anywhere' }}
      >
        {question}
      </Typography>
      {!answer && (
        <>
          <Typography sx={{ mb: '1.25rem', fontSize: '1.125rem', lineHeight: 1.6 }}>
            Nothing in the map matched, and the agent was told so.
            {closest &&
              ` The closest component is ${closest.name}. If it should cover this, add it to the explanation.`}
          </Typography>
          {closest && open(closest.componentId, closest.name)}
        </>
      )}
      {answer && (
        <>
          <Typography sx={{ mb: '1.25rem', color: color.light }}>
            The agent was shown{' '}
            <Box component="b" sx={{ color: color.ink }}>
              {answer.name}
            </Box>
          </Typography>
          {answer.unknown && (
            <Typography sx={{ mb: '1rem', overflowWrap: 'anywhere' }}>
              Not in the mapped code: {answer.unknown.join(', ')}. The agent was told that this may only be
              the closest code.
            </Typography>
          )}
          {paragraphs(answer.explanation).map((paragraph, i) => (
            <Typography
              key={`${i}${paragraph}`}
              sx={{ mb: '1rem', fontSize: '1.125rem', lineHeight: 1.6, overflowWrap: 'anywhere' }}
            >
              {paragraph}
            </Typography>
          ))}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.75rem', mt: '1.25rem' }}>
            {open(answer.componentId, answer.name)}
            {onMap.has(answer.componentId) && (
              <Button
                variant="outlined"
                component={Link}
                to={paths.map(repositoryId, viewOf(answer.componentId, answer.snippets[0]?.fileId))}
              >
                Show on map
              </Button>
            )}
          </Box>
          <Box sx={{ mt: '1.75rem', borderTop: `1px solid ${color.rule}` }}>
            <Connections width="6.25rem" uses={answer.uses.map(target)} usedBy={answer.usedBy.map(target)} />
          </Box>
          {answer.others?.map(({ id, name, explanation }) => (
            <Box key={id} sx={{ mt: '1.5rem' }}>
              <Box sx={{ color: color.light }}>Also shown: {name}</Box>
              {explanation}
            </Box>
          ))}
          <Places title="Used at" places={answer.mentions} />
          {answer.snippets.map((snippet) => (
            <Box key={`${snippet.fileId}:${snippet.startLine}`}>
              <Box sx={{ mt: '1.5rem', fontFamily: mono, fontSize: '.94rem', overflowWrap: 'anywhere' }}>
                {snippet.path}:{snippet.startLine}
              </Box>
              {snippet.component && <Box sx={{ mt: '.3rem' }}>Component: {snippet.component}</Box>}
              {snippet.about && <Box sx={{ mt: '.3rem', color: color.light }}>{snippet.about}</Box>}
              <Code snippet={snippet} sx={{ mt: '.6rem' }} />
            </Box>
          ))}
          <Places title="Set elsewhere in these files" places={answer.constants} />
          <Places title="Not shown, may be related" places={answer.more} />
        </>
      )}
    </>
  );
}
