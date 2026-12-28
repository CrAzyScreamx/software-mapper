import { zodResolver } from '@hookform/resolvers/zod';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { ClaudeAccess, Settings } from 'shared/api';
import { z } from 'zod';
import { Field } from '../../components/Field.tsx';
import { Problem } from '../../components/Problem.tsx';
import { Segments } from '../../components/Segments.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { api } from '../../lib/api.ts';
import { longDate, weekly } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { mono } from '../../theme.ts';
import { Note, Section } from './Section.tsx';
import { sure } from '../../lib/sure.ts';

const texts = {
  apiKey: {
    label: 'New API key',
    missing: 'Paste the key first.',
    saved: 'Key saved. Claude now uses this API key.',
  },
  subscription: {
    label: 'Token',
    missing: 'Paste the token first.',
    saved: 'Token saved. Claude now uses your subscription.',
  },
};
const names = { apiKey: 'the API key', subscription: 'your subscription' };

function stateText(claude: Settings['claude'], access: ClaudeAccess) {
  const has = access === 'apiKey' ? claude.apiKeyEnding !== null : claude.subscriptionUntil !== null;
  if (!has)
    return { has, text: `Not connected.${claude.active ? ` Claude is using ${names[claude.active]}.` : ''}` };
  const inUse = claude.active === access;
  if (access === 'apiKey')
    return {
      has,
      text: inUse
        ? `In use: API key ending in ${claude.apiKeyEnding}`
        : `API key ending in ${claude.apiKeyEnding} is saved, but not in use`,
    };
  return {
    has,
    text: inUse
      ? `In use: Claude subscription, until ${longDate(sure(claude.subscriptionUntil))}`
      : 'Subscription token is saved, but not in use',
  };
}

type FormProps = { access: ClaudeAccess; onSave: (value: string) => Promise<void> };

function CredentialForm({ access, onSave }: FormProps) {
  const text = texts[access];
  const schema = z.object({
    value: z
      .string()
      .trim()
      .min(1, text.missing)
      .startsWith('sk-ant-', 'That doesn’t look right. It should start with sk-ant-.'),
  });
  const { busy, error, run } = useAction();
  const { register, handleSubmit, reset, formState } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { value: '' },
  });
  const save = handleSubmit(({ value }) => {
    run(async () => {
      await onSave(value);
      reset();
    });
  });
  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <Field
        id="credential"
        label={text.label}
        type="password"
        maxWidth="34rem"
        field={register('value')}
        error={formState.errors.value?.message ?? error}
      >
        <Button variant="outlined" type="submit" disabled={busy}>
          Save
        </Button>
      </Field>
    </form>
  );
}

type Props = { settings: Settings; onChange: (settings: Settings, note: string) => void };

export function ClaudeSection({ settings, onChange }: Props) {
  const { claude } = settings;
  const [view, setView] = useState<ClaudeAccess>(claude.active ?? 'apiKey');
  const { busy, error, run, clear } = useAction();
  const state = stateText(claude, view);
  const activate = () => {
    run(async () => {
      onChange(
        await api.put<Settings>('/settings/claude/active', { access: view }),
        `Claude now uses ${names[view]}.`,
      );
    });
  };
  return (
    <Section id="claude" title="Claude">
      <Box sx={{ mb: '1.1rem', display: 'flex' }}>
        <Segments
          label="How Claude is paid for"
          value={view}
          options={{ apiKey: 'API key', subscription: 'Claude subscription' }}
          onChange={(next) => {
            clear();
            setView(next);
          }}
        />
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '1rem', minHeight: '2.3rem', mb: '.8rem' }}>
        <span>{state.text}</span>
        {state.has && claude.active !== view && (
          <Button variant="outlined" disabled={busy} onClick={activate}>
            Use this instead
          </Button>
        )}
      </Box>
      <Problem>{error}</Problem>
      {view === 'subscription' && claude.active === view && claude.weeklyUse !== null && (
        <Note>{weekly(claude.weeklyUse)}.</Note>
      )}
      {view === 'subscription' && (
        <Note>
          Run{' '}
          <Box component="span" sx={{ fontFamily: mono, fontSize: '.93em', color: color.ink }}>
            claude setup-token
          </Box>{' '}
          on your computer and paste the token here. It works for one year.
        </Note>
      )}
      <CredentialForm
        key={view}
        access={view}
        onSave={async (value) => {
          onChange(await api.put<Settings>('/settings/claude', { access: view, value }), texts[view].saved);
        }}
      />
    </Section>
  );
}
