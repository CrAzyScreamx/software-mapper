import { zodResolver } from '@hookform/resolvers/zod';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputBase from '@mui/material/InputBase';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useBlocker } from 'react-router-dom';
import type { Explanation, KeepExplanation, SaveExplanation } from 'shared/api';
import { z } from 'zod';
import { Ask } from '../../components/Ask.tsx';
import { Hidden } from '../../components/Hidden.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { useKeepFocus } from '../../hooks/useKeepFocus.ts';
import { api } from '../../lib/api.ts';
import { paragraphs } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';

const schema = z.object({ text: z.string().trim().min(1, 'Write an explanation, or cancel.') });

type EditorProps = { text: string; onSave: (text: string) => Promise<void>; onDone: () => void };

function Editor({ text, onSave, onDone }: EditorProps) {
  const { busy, error, run } = useAction();
  const [saved, setSaved] = useState(false);
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { text },
  });
  const { ref, ...field } = register('text');
  const save = handleSubmit((values) => {
    run(async () => {
      await onSave(values.text);
      setSaved(true);
    });
  });
  const { isDirty } = formState;
  const blocker = useBlocker(isDirty);
  useEffect(() => {
    if (!saved) return;
    // Someone who left while it was being saved can go now.
    if (blocker.state === 'blocked') blocker.proceed();
    onDone();
  }, [saved, blocker, onDone]);
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [isDirty]);
  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <label htmlFor="explanation" style={{ position: 'relative' }}>
        <Hidden>Explanation</Hidden>
      </label>
      <InputBase
        id="explanation"
        multiline
        autoFocus
        minRows={7}
        error={!!formState.errors.text}
        inputRef={ref}
        {...field}
        sx={{ maxWidth: '62ch', p: '.7rem .85rem', fontSize: '1.1rem', lineHeight: 1.6 }}
        slotProps={{ input: { sx: { p: 0, height: 'auto' }, 'aria-describedby': 'explanation-note' } }}
      />
      <Problem id="explanation-note">{formState.errors.text?.message ?? ''}</Problem>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '.8rem', mt: '.8rem' }}>
        <Button variant="contained" type="submit" disabled={busy}>
          Save
        </Button>
        <Button variant="outlined" disabled={busy} onClick={onDone}>
          Cancel
        </Button>
        <Box component="span" sx={{ color: color.light }}>
          Agents will get your text.
        </Box>
      </Box>
      <Problem>{error}</Problem>
      {blocker.state === 'blocked' && (
        <Ask
          question={
            busy
              ? 'Your changes to this explanation are still being saved.'
              : 'Your changes to this explanation aren’t saved.'
          }
          yes={busy ? 'Leave without waiting' : 'Leave without saving'}
          no="Keep editing"
          onYes={blocker.proceed}
          onNo={blocker.reset}
        />
      )}
    </form>
  );
}

type Props = {
  path: string;
  explanation: Explanation;
  /** The component has no files anymore. */
  gone: boolean;
  onChange: (explanation: Explanation) => void;
};

export function ExplanationPanel({ path, explanation, gone, onChange }: Props) {
  // What was on the screen when editing began. The map can change while the owner writes.
  const [editing, setEditing] = useState<Explanation | null>(null);
  const [changes, setChanges] = useState(0);
  const edit = useRef<HTMLButtonElement>(null);
  useKeepFocus(edit, changes);
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const { text, writtenBy, codeChanged, suggestion, version } = explanation;
  const stopEditing = useCallback(() => {
    setEditing(null);
    setChanges((n) => n + 1);
  }, []);
  const change = (send: () => Promise<Explanation>) => {
    run(async () => {
      onChange(await send());
      setAsking(false);
      setChanges((n) => n + 1);
    });
  };
  const useClaude = () => {
    setAsking(true);
  };
  const mine = writtenBy === 'owner';
  if (editing)
    return (
      <Editor
        text={editing.text}
        onSave={async (next) => {
          const body: SaveExplanation = { text: next, version: editing.version };
          onChange(await api.put(path, body));
        }}
        onDone={stopEditing}
      />
    );
  const shown = paragraphs(text);
  return (
    <>
      <Box sx={{ fontSize: '1.1rem', lineHeight: 1.6, maxWidth: '62ch', overflowWrap: 'anywhere' }}>
        {(shown.length ? shown : ['Not explained yet.']).map((paragraph, i) => (
          <Box component="p" key={`${i}${paragraph}`} sx={{ m: '0 0 .8em' }}>
            {paragraph}
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '1rem', color: color.light }}>
        <span>{mine ? 'Edited by you' : 'Written by Claude'}</span>
        <Button
          ref={edit}
          onClick={() => {
            setAsking(false);
            setEditing(explanation);
          }}
        >
          Edit
        </Button>
        {mine && suggestion === null && (
          <Button disabled={busy} onClick={useClaude}>
            Use Claude’s text
          </Button>
        )}
      </Box>
      {asking && mine && (
        <Ask
          question="This replaces your text with Claude’s. Your text can’t be brought back."
          yes="Replace my text"
          busy={busy}
          onYes={() => {
            change(() => api.post(`${path}/use-claude`));
          }}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
      <Problem>{error}</Problem>
      {codeChanged && (
        <Box
          component="section"
          aria-label="Changed code"
          sx={{
            maxWidth: '44rem',
            mt: '1.6rem',
            p: '1rem 1.2rem',
            border: `1px solid ${color.accent}`,
            borderRadius: '6px',
            boxSizing: 'border-box',
          }}
        >
          <b>{gone ? 'The code of this component is gone' : 'The code changed after your edit'}</b>
          <Typography sx={{ m: '.3rem 0 .2rem', color: color.light }}>
            {gone
              ? 'Your text stays here. Agents are told that the code is gone.'
              : suggestion === null
                ? 'Claude hasn’t explained the new code yet.'
                : 'Claude would now write:'}
          </Typography>
          {suggestion !== null && (
            <Typography sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{suggestion}</Typography>
          )}
          {!gone && (
            <Box sx={{ display: 'flex', gap: '.8rem', mt: '.9rem' }}>
              <Button
                variant="outlined"
                disabled={busy}
                onClick={() => {
                  const body: KeepExplanation = { version };
                  change(() => api.post(`${path}/keep`, body));
                }}
              >
                Keep my text
              </Button>
              {suggestion !== null && (
                <Button variant="outlined" disabled={busy} onClick={useClaude}>
                  Use Claude’s text
                </Button>
              )}
            </Box>
          )}
        </Box>
      )}
    </>
  );
}
