import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useState } from 'react';
import type { Repository, Settings } from 'shared/api';
import { Ask } from '../../components/Ask.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { api } from '../../lib/api.ts';
import { ago, count } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { apiPath } from '../../lib/paths.ts';
import { Note, Section } from './Section.tsx';

const stateOf = ({ status, mappedAt }: Repository) => {
  if (status === 'building') return mappedAt ? 'Updating' : 'Building';
  if (status === 'stale') return 'Code changed since the last map';
  if (status === 'stopped') return 'Last build stopped';
  if (status === 'failed') return 'Last build failed';
  return mappedAt ? `Mapped ${ago(mappedAt)}` : 'Mapped';
};

type Props = { github: Settings['github']; repositories: Repository[]; onDeleted: (note: string) => void };

export function GitHubSection({ github, repositories, onDeleted }: Props) {
  const [asking, setAsking] = useState('');
  const { busy, error, run, clear } = useAction();
  const remove = ({ id, name }: Repository) => {
    run(async () => {
      await api.delete(apiPath(id));
      setAsking('');
      onDeleted(`Deleted the map of ${name}.`);
    });
  };
  return (
    <Section id="github" title="GitHub">
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '1rem', mb: '.8rem' }}>
        <span>Can read {count(github.repositories, 'repository', 'repositories')} and can’t change code</span>
        <Button variant="outlined" href={github.installUrl} target="_blank" rel="noreferrer">
          Change on GitHub
        </Button>
      </Box>
      <Note>
        Maps update after every push to main. If GitHub can’t reach this server, it checks every 15 minutes
        instead.
      </Note>
      <Box sx={{ maxWidth: '44rem' }}>
        {repositories.map((repository) => (
          <Box key={repository.id}>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: '1rem',
                minHeight: '3rem',
                borderTop: `1px solid ${color.rule}`,
              }}
            >
              <Box
                component="span"
                title={repository.name}
                sx={{
                  width: '11rem',
                  flex: 'none',
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {repository.name}
              </Box>
              <Box
                component="span"
                sx={{ flex: 1, minWidth: 0, color: color.light, overflowWrap: 'anywhere' }}
              >
                {stateOf(repository)}
              </Box>
              <Button
                onClick={() => {
                  if (busy) return;
                  clear();
                  setAsking(repository.id);
                }}
                aria-label={`Delete map of ${repository.name}`}
              >
                Delete map
              </Button>
            </Box>
            {asking === repository.id && (
              <>
                <Ask
                  question={`This deletes the map of ${repository.name} and your edits to it. It can’t be undone. The code isn’t touched.`}
                  yes="Delete map"
                  busy={busy}
                  onYes={() => {
                    remove(repository);
                  }}
                  onNo={() => {
                    setAsking('');
                  }}
                />
                <Problem>{error}</Problem>
              </>
            )}
          </Box>
        ))}
      </Box>
    </Section>
  );
}
