import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { Link } from 'react-router-dom';
import type { CodeMap, Lookup } from 'shared/api';
import { Code } from '../../components/Code.tsx';
import { Connections } from '../../components/Connections.tsx';
import { paragraphs } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { paths } from '../../lib/paths.ts';
import { mono } from '../../theme.ts';

type Props = { repositoryId: string; lookup: Lookup; map: CodeMap | undefined };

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
    <Box component="section" aria-label="Answer" sx={{ overflow: 'auto', p: '1.6rem 2rem 2rem' }}>
      <Box sx={{ maxWidth: '50rem' }}>
        <Typography
          component="h2"
          sx={{ mb: '1em', fontSize: '1.45rem', fontWeight: 650, lineHeight: 1.3, overflowWrap: 'anywhere' }}
        >
          {question}
        </Typography>
        {!answer && (
          <>
            <Typography sx={{ mb: '1.2rem', maxWidth: '58ch' }}>
              Nothing in the map matched, and the agent was told so.
              {closest &&
                ` The closest component is ${closest.name}. If it should cover this, add it to the explanation.`}
            </Typography>
            {closest && open(closest.componentId, closest.name)}
          </>
        )}
        {answer && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '1rem', mb: '1.2rem' }}>
              <Box component="span" sx={{ color: color.light, whiteSpace: 'nowrap' }}>
                What the agent got
              </Box>
              <Box component="span" sx={{ ml: 'auto', display: 'flex', gap: '.6rem', minWidth: 0 }}>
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
            </Box>
            <Box sx={{ pt: '1.2rem', borderTop: `1px solid ${color.rule}` }}>
              {paragraphs(answer.explanation).map((paragraph, i) => (
                <Typography
                  key={`${i}${paragraph}`}
                  sx={{
                    mb: '1rem',
                    fontSize: '1.1rem',
                    lineHeight: 1.6,
                    maxWidth: '62ch',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {paragraph}
                </Typography>
              ))}
              <Connections legend uses={answer.uses.map(target)} usedBy={answer.usedBy.map(target)} />
              {answer.snippets.map((snippet) => (
                <Box key={`${snippet.fileId}:${snippet.startLine}`}>
                  <Box
                    sx={{
                      mt: '1.5rem',
                      color: color.light,
                      fontFamily: mono,
                      fontSize: '.93rem',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {snippet.path}:{snippet.startLine}
                  </Box>
                  <Code snippet={snippet} sx={{ mt: '.6rem' }} />
                </Box>
              ))}
            </Box>
          </>
        )}
      </Box>
    </Box>
  );
}
