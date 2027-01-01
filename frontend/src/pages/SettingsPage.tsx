import Box from '@mui/material/Box';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { Settings } from 'shared/api';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading } from '../components/PageState.tsx';
import { AgentsSection } from '../features/settings/AgentsSection.tsx';
import { ClaudeSection } from '../features/settings/ClaudeSection.tsx';
import { GitHubSection } from '../features/settings/GitHubSection.tsx';
import { SpendingSection } from '../features/settings/SpendingSection.tsx';
import { useApi } from '../hooks/useApi.ts';
import { useShell } from '../hooks/useShell.ts';
import { color } from '../lib/palette.ts';

const tabs = [
  { id: 'claude', name: 'Claude' },
  { id: 'agents', name: 'Agents' },
  { id: 'spending', name: 'Spending' },
  { id: 'github', name: 'GitHub' },
];

export function SettingsPage() {
  const { repositories, reloadRepositories } = useShell();
  const { data, error, reload, setData } = useApi<Settings>('/settings');
  const [note, setNote] = useState('');
  const { hash } = useLocation();
  const change = (next: Settings, text: string) => {
    setData(() => next);
    setNote(text);
  };
  const on = tabs.find(({ id }) => `#${id}` === hash)?.id ?? 'claude';
  return (
    <>
      <PageHeader
        title="Settings"
        tabs={tabs.map(({ id, name }) => ({ name, to: `#${id}`, on: id === on }))}
      />
      {data ? (
        // All of them stay, so that a new command or half a form survives a look at another tab.
        tabs.map(({ id, name }) => (
          <Box key={id} component="section" aria-label={name} hidden={id !== on} sx={{ p: '2rem 2rem 5rem' }}>
            {id === 'claude' && <ClaudeSection settings={data} onChange={change} />}
            {id === 'agents' && (
              <AgentsSection repositories={repositories} onNote={setNote} onCreated={reloadRepositories} />
            )}
            {id === 'spending' && <SpendingSection settings={data} onChange={change} />}
            {id === 'github' && (
              <GitHubSection
                github={data.github}
                repositories={repositories}
                onDeleted={(text) => {
                  setNote(text);
                  reloadRepositories();
                }}
              />
            )}
          </Box>
        ))
      ) : error ? (
        <LoadFailed title="Settings didn’t load" error={error} onRetry={reload} />
      ) : (
        <Loading />
      )}
      <Box
        role="status"
        sx={{
          position: 'fixed',
          left: '17rem',
          right: 0,
          bottom: 0,
          '&:not(:empty)': {
            p: '.75rem 2rem',
            background: color.raise,
            borderTop: `1px solid ${color.rule}`,
          },
        }}
      >
        {note}
      </Box>
    </>
  );
}
