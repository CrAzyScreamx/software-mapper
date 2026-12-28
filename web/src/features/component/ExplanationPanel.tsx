import { zodResolver } from '@hookform/resolvers/zod';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputBase from '@mui/material/InputBase';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useBlocker } from 'react-router-dom';
import type { Explanation } from 'shared/api';
import { z } from 'zod';
import { Ask } from '../../components/Ask.tsx';
import { Hidden } from '../../components/Hidden.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { api } from '../../lib/api.ts';
import { paragraphs } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';

const schema = z.object({ text: z.string().trim().min(1, 'Write an explanation, or cancel.') });

type EditorProps = { text: string; busy: boolean; onSave: (text: string) => void; onCancel: () => void };

function Editor({ text, busy, onSave, onCancel }: EditorProps) {
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { text },
  });
  const { ref, ...field } = register('text');
  const save = handleSubmit((values) => {
    onSave(values.text);
  });
  const { isDirty } = formState;
  const blocker = useBlocker(isDirty && !busy);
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
        <Button variant="outlined" onClick={onCancel}>
          Cancel
        </Button>
        <Box component="span" sx={{ color: color.light }}>
          Agents will get your text.
        </Box>
      </Box>
      {blocker.state === 'blocked' && (
        <Ask
          question="Your changes to this explanation aren’t saved."
          yes="Leave without saving"
          no="Keep editing"
          onYes={blocker.proceed}
          onNo={blocker.reset}
        />
      )}
    </form>
  );
}

type Props = { path: string; explanation: Explanation; onChange: (explanation: Explanation) => void };

export function ExplanationPanel({ path, explanation, onChange }: Props) {
  const [editing, setEditing] = useState(false);
  const { busy, error, run } = useAction();
  const { text, writtenBy, suggestion } = explanation;
  const change = (send: () => Promise<Explanation>) => {
    run(async () => {
      onChange(await send());
      setEditing(false);
    });
  };
  const useClaude = () => {
    change(() => api.post(`${path}/use-claude`));
  };
  const mine = writtenBy === 'owner';
  if (editing)
    return (
      <>
        <Editor
          text={text}
          busy={busy}
          onSave={(next) => {
            change(() => api.put(path, { text: next }));
          }}
          onCancel={() => {
            setEditing(false);
          }}
        />
        <Problem>{error}</Problem>
      </>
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
          onClick={() => {
            setEditing(true);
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
      <Problem>{error}</Problem>
      {suggestion !== null && (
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
          <b>The code changed after your edit</b>
          <Typography sx={{ m: '.3rem 0 .2rem', color: color.light }}>Claude would now write:</Typography>
          <Typography sx={{ mb: '.9rem', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
            {suggestion}
          </Typography>
          <Box sx={{ display: 'flex', gap: '.8rem' }}>
            <Button
              variant="outlined"
              disabled={busy}
              onClick={() => {
                change(() => api.post(`${path}/keep`));
              }}
            >
              Keep my text
            </Button>
            <Button variant="outlined" disabled={busy} onClick={useClaude}>
              Use Claude’s text
            </Button>
          </Box>
        </Box>
      )}
    </>
  );
}
