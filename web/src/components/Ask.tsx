import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useEffect, useRef } from 'react';
import { color } from '../lib/palette.ts';

type Props = {
  question: string;
  yes: string;
  no?: string;
  busy?: boolean;
  onYes: () => void;
  onNo: () => void;
};

/** Asks before something that can't be undone. Focus starts on the safe answer and returns afterwards. */
export function Ask({ question, yes, no = 'Cancel', busy = false, onYes, onNo }: Props) {
  const safe = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    safe.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return (
    <Box
      role="alertdialog"
      aria-label={question}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onNo();
      }}
      sx={{
        maxWidth: '40rem',
        m: '.8rem 0',
        p: '1rem 1.2rem',
        border: `1px solid ${color.accent}`,
        borderRadius: '6px',
        boxSizing: 'border-box',
      }}
    >
      <Typography sx={{ mb: '.8rem', overflowWrap: 'anywhere' }}>{question}</Typography>
      <Box sx={{ display: 'flex', gap: '.7rem' }}>
        <Button variant="outlined" disabled={busy} onClick={onYes}>
          {yes}
        </Button>
        <Button ref={safe} onClick={onNo}>
          {no}
        </Button>
      </Box>
    </Box>
  );
}
