import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import NativeSelect from '@mui/material/NativeSelect';
import InputBase from '@mui/material/InputBase';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AgentCommand, Repository } from 'shared/api';
import { Ask } from '../../components/Ask.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { api } from '../../lib/api.ts';
import { color } from '../../lib/palette.ts';
import { apiPath } from '../../lib/paths.ts';
import { mono } from '../../theme.ts';
import { Note, Section } from './Section.tsx';

const Arrow = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    fill="none"
    stroke={color.light}
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ position: 'absolute', right: '.75rem', width: '1em', height: '1em', pointerEvents: 'none' }}
  >
    <path d="M3 5.5 8 10.5 13 5.5" />
  </svg>
);

type Props = { repositories: Repository[]; onNote: (note: string) => void };

/** Only a hash of the token is stored, so the command can be shown only right after its token is created. */
export function AgentsSection({ repositories, onNote }: Props) {
  const [search] = useSearchParams();
  const [picked, setPicked] = useState(search.get('repository') ?? '');
  const [asking, setAsking] = useState(false);
  const [command, setCommand] = useState('');
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  const repository = repositories.find(({ id }) => id === picked) ?? repositories[0];
  const intro = (
    <Note>An agent connects to one repository. Run this in the project where the agent works.</Note>
  );
  if (!repository)
    return (
      <Section id="agents" title="Agents">
        <Note>An agent connects to one repository. Map a repository first.</Note>
      </Section>
    );
  const create = () => {
    run(async () => {
      const made = await api.post<AgentCommand>(apiPath(repository.id, '/token'));
      setCommand(made.command);
      setCopied(false);
      setAsking(false);
      onNote('Token created. Run the new command wherever an agent is connected.');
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
    <Section id="agents" title="Agents">
      {intro}
      <Box sx={{ mb: '1.2rem' }}>
        <Box
          component="label"
          htmlFor="repository"
          sx={{ display: 'block', mb: '.4rem', color: color.light }}
        >
          Repository
        </Box>
        <NativeSelect
          value={repository.id}
          onChange={(event) => {
            setPicked(event.target.value);
            setCommand('');
            setAsking(false);
          }}
          input={<InputBase />}
          IconComponent={Arrow}
          inputProps={{ id: 'repository' }}
          sx={{
            maxWidth: '16rem',
            '& select.MuiNativeSelect-select': {
              p: '0 2.5rem 0 .75rem',
              height: 'calc(2.3rem - 2px)',
              borderRadius: '6px',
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
              maxWidth: '52rem',
              p: '.9rem 1rem',
              background: color.dark,
              border: `1px solid ${color.rule}`,
              borderRadius: '6px',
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
      {!asking && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '.7rem', mt: '.9rem' }}>
          {command && (
            <Button variant="outlined" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy command'}
            </Button>
          )}
          <Button
            variant={command ? 'text' : 'outlined'}
            onClick={() => {
              setAsking(true);
            }}
          >
            {command ? 'Replace token' : 'Create command'}
          </Button>
        </Box>
      )}
      {asking && (
        <Ask
          question={`Agents that already use a token for ${repository.name} stop working until you run the new command.`}
          yes={command ? 'Replace token' : 'Create command'}
          busy={busy}
          onYes={create}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
      <Problem>{error}</Problem>
    </Section>
  );
}
