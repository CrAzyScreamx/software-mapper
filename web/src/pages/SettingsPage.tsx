import Box from '@mui/material/Box';
import { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { Settings } from 'shared/api';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading } from '../components/PageState.tsx';
import { StatusLine } from '../components/StatusLine.tsx';
import { AgentsSection } from '../features/settings/AgentsSection.tsx';
import { ClaudeSection } from '../features/settings/ClaudeSection.tsx';
import { GitHubSection } from '../features/settings/GitHubSection.tsx';
import { SpendingSection } from '../features/settings/SpendingSection.tsx';
import { useApi } from '../hooks/useApi.ts';
import { useShell } from '../hooks/useShell.ts';
import { color } from '../lib/palette.ts';

export function SettingsPage() {
  const { repositories, reloadRepositories } = useShell();
  const { data, error, reload, setData } = useApi<Settings>('/settings');
  const [note, setNote] = useState('');
  const { hash } = useLocation();
  const change = (next: Settings, text: string) => {
    setData(() => next);
    setNote(text);
  };
  const scrollToHash = useCallback(
    (element: HTMLElement | null) => {
      if (element && hash) element.querySelector(`[id="${CSS.escape(hash.slice(1))}"]`)?.scrollIntoView();
    },
    [hash],
  );
  return (
    <>
      <PageHeader title="Settings" />
      {data ? (
        <Box ref={scrollToHash} sx={{ maxWidth: '66rem', p: '0 1.4rem 3rem' }}>
          <ClaudeSection settings={data} onChange={change} />
          <AgentsSection repositories={repositories} onNote={setNote} onCreated={reloadRepositories} />
          <SpendingSection settings={data} onChange={change} />
          <GitHubSection
            github={data.github}
            repositories={repositories}
            onDeleted={(text) => {
              setNote(text);
              reloadRepositories();
            }}
          />
        </Box>
      ) : error ? (
        <LoadFailed title="Settings didn’t load" error={error} onRetry={reload} />
      ) : (
        <Loading />
      )}
      <Box
        sx={{
          position: 'fixed',
          left: '15rem',
          right: 0,
          bottom: 0,
          '& [role=status]': { color: color.ink },
          ...(note && { p: '.35rem 0', background: color.raise, borderTop: `1px solid ${color.rule}` }),
        }}
        style={note ? {} : { height: 0, overflow: 'hidden' }}
      >
        <StatusLine>{note}</StatusLine>
      </Box>
    </>
  );
}
