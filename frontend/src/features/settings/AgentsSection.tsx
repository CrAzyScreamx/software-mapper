import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import NativeSelect from '@mui/material/NativeSelect';
import InputBase from '@mui/material/InputBase';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AgentCommand, Repository } from 'shared/api';
import { Ask } from '../../components/Ask.tsx';
import { Icon } from '../../components/Icon.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { api } from '../../lib/api.ts';
import { color } from '../../lib/palette.ts';
import { apiPath } from '../../lib/paths.ts';
import { mono } from '../../theme.ts';
import { Note } from './Note.tsx';

const Arrow = () => (
  <Box
    component="span"
    sx={{
      position: 'absolute',
      right: '.875rem',
      display: 'flex',
      color: color.light,
      pointerEvents: 'none',
    }}
  >
    <Icon shape="down" />
  </Box>
);

type Props = { repositories: Repository[]; onNote: (note: string) => void; onCreated: () => void };

/** Only a hash of the token is stored, so the command can be shown only right after its token is created. */
export function AgentsSection({ repositories, onNote, onCreated }: Props) {
  const [search] = useSearchParams();
  const [picked, setPicked] = useState(search.get('repository') ?? '');
  const [asking, setAsking] = useState(false);
  const [made, setMade] = useState({ repositoryId: '', command: '' });
  const [copied, setCopied] = useState(false);
  const { busy, error, run, clear } = useAction();
  const repository = repositories.find(({ id }) => id === picked) ?? repositories[0];
  const command = made.repositoryId === repository?.id ? made.command : '';
  const replaces = command !== '' || !!repository?.hasAgentToken;
  if (!repository) return <Note>An agent connects to one repository. Map a repository first.</Note>;
  const create = () => {
    run(async () => {
      const answer = await api.post<AgentCommand>(apiPath(repository.id, '/token'));
      setMade({ repositoryId: repository.id, command: answer.command });
      onCreated();
      setCopied(false);
      setAsking(false);
      onNote(
        replaces
          ? 'Token replaced. Run the new command wherever an agent is connected.'
          : 'Token created. Run the command where your agent works.',
      );
    });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      onNote('Your browser blocked copying. Select the command and copy it yourself.');
    }
  };
  return (
    <>
      <Note>An agent connects to one repository. Run the command in the project where the agent works.</Note>
      <Box sx={{ mb: '1.2rem' }}>
        <Box component="label" htmlFor="repository" sx={{ display: 'block', mb: '.375rem', fontWeight: 600 }}>
          Repository
        </Box>
        <NativeSelect
          value={repository.id}
          // The new token shows only once, so its repository has to stay open until it is there.
          disabled={busy}
          onChange={(event) => {
            clear();
            setPicked(event.target.value);
            setMade({ repositoryId: '', command: '' });
            setAsking(false);
          }}
          input={<InputBase />}
          IconComponent={Arrow}
          inputProps={{ id: 'repository' }}
          sx={{
            maxWidth: '18.75rem',
            '& select.MuiNativeSelect-select': {
              p: '0 2.75rem 0 .875rem',
              height: 'calc(2.75rem - 2px)',
              borderRadius: '3px',
              cursor: 'pointer',
              textOverflow: 'ellipsis',
              '&:focus': { background: 'none' },
            },
            '& option': { background: `${color.dark} !important` },
          }}
        >
          {repositories.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
      </Box>
      {command && (
        <>
          <Box
            tabIndex={0}
            role="region"
            aria-label="Command"
            sx={{
              fontFamily: mono,
              fontSize: '.93rem',
              boxSizing: 'border-box',
              maxWidth: '69rem',
              p: '.9rem 1rem',
              border: `1px solid ${color.rule}`,
              borderRadius: '3px',
              lineHeight: 1.65,
              overflowWrap: 'anywhere',
            }}
          >
            {command}
          </Box>
          <Box sx={{ mt: '.6rem', color: color.light }}>
            Copy it now. The token isn’t shown again after you leave this page.
          </Box>
        </>
      )}
      {!command && !asking && <Note>The command holds a new token, which is shown only once.</Note>}
      {(!asking || replaces) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '.7rem', mt: '.9rem' }}>
          {command && (
            <Button variant="contained" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy command'}
            </Button>
          )}
          <Button
            variant={command ? 'text' : 'outlined'}
            onClick={() => {
              if (replaces) setAsking(true);
              else create();
            }}
          >
            {replaces ? 'Replace token' : 'Create command'}
          </Button>
        </Box>
      )}
      {asking && (
        <Ask
          question={`Agents using the current token for ${repository.name} stop working until you run the new command.`}
          yes="Replace token"
          busy={busy}
          onYes={create}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
      <Problem>{error}</Problem>
    </>
  );
}
