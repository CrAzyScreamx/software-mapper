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
  /** For something that can't be brought back. */
  danger?: boolean;
  onYes: () => void;
  onNo: () => void;
};

/** Asks before something that can't be undone. Focus starts on the safe answer and returns afterwards. */
export function Ask({ question, yes, no = 'Cancel', busy = false, danger = false, onYes, onNo }: Props) {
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
        border: `1px solid ${danger ? color.trouble : color.accent}`,
        borderRadius: '3px',
        boxSizing: 'border-box',
      }}
    >
      <Typography sx={{ mb: '.8rem', overflowWrap: 'anywhere' }}>{question}</Typography>
      <Box sx={{ display: 'flex', gap: '.7rem' }}>
        <Button
          variant="outlined"
          disabled={busy}
          onClick={onYes}
          {...(danger && { sx: { borderColor: color.trouble, color: color.trouble } })}
        >
          {yes}
        </Button>
        <Button variant="outlined" ref={safe} onClick={onNo}>
          {no}
        </Button>
      </Box>
    </Box>
  );
}
