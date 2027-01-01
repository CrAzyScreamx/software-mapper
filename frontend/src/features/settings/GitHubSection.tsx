import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { Repository, Settings } from 'shared/api';
import { Ask } from '../../components/Ask.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { api } from '../../lib/api.ts';
import { count } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { apiPath } from '../../lib/paths.ts';
import { statusText } from '../../lib/status.ts';
import { Lead, Note } from './Note.tsx';
import { Organizations } from './Organizations.tsx';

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
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '1.25rem', mb: '.5rem' }}>
        <Lead>
          Can read {count(github.repositories, 'repository', 'repositories')}
          {github.accounts.length > 0 && ` of ${github.accounts.join(', ')}`} and can’t change code
        </Lead>
        <Button variant="outlined" href={github.installUrl} target="_blank" rel="noreferrer">
          Change on GitHub
        </Button>
      </Box>
      <Note>
        Maps update after every push to a repository’s default branch. If GitHub can’t reach this server, it
        checks every 15 minutes instead.
      </Note>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 27.5rem) minmax(0, 37.5rem)',
          gap: '4rem',
          alignItems: 'start',
          mt: '1.75rem',
        }}
      >
        <Organizations github={github} />
        <div>
          <Typography variant="h3" sx={{ pb: '.625rem', borderBottom: `1px solid ${color.rule}` }}>
            Your maps
          </Typography>
          {repositories.map((repository) => (
            <Box
              key={repository.id}
              sx={{ borderBottom: `1px solid ${color.rule}`, '&:last-child': { border: 0 } }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: '1rem', minHeight: '3.25rem' }}>
                <Box component="span" sx={{ flex: '1 1 0', fontWeight: 700, overflowWrap: 'anywhere' }}>
                  {repository.name}
                </Box>
                <Box component="span" sx={{ flex: '1 1 0', color: color.light }}>
                  {statusText(repository)}
                </Box>
                <Button
                  onClick={() => {
                    if (busy) return;
                    clear();
                    setAsking(repository.id);
                  }}
                  aria-label={`Delete map of ${repository.name}`}
                  sx={{ pr: 0 }}
                >
                  Delete map
                </Button>
              </Box>
              {asking === repository.id && (
                <>
                  <Ask
                    danger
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
        </div>
      </Box>
    </>
  );
}
