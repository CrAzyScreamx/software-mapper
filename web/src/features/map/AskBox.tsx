import InputBase from '@mui/material/InputBase';
import { useEffect, useState } from 'react';
import type { SearchHit } from 'shared/api';
import { useApi } from '../../hooks/useApi.ts';
import { apiPath } from '../../lib/paths.ts';

type Props = {
  repositoryId: string;
  onHit: (hit: NonNullable<SearchHit>) => void;
  onNote: (note: string) => void;
};

/** Selects what an agent would get while the owner types. */
export function AskBox({ repositoryId, onHit, onNote }: Props) {
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setAsked(text.trim());
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);
  const question = asked.length > 2 ? asked : '';
  const { data, error } = useApi<SearchHit>(
    question ? apiPath(repositoryId, `/search?q=${encodeURIComponent(question)}`) : null,
  );
  useEffect(() => {
    onNote(error ?? (data === null ? 'No component matches that yet.' : ''));
    if (data) onHit(data);
    // Only a new answer moves the selection, so the owner can still select something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, error]);
  return (
    <InputBase
      type="search"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') setAsked(text.trim());
      }}
      placeholder="Ask what an agent would ask"
      sx={{ flex: '0 1 19rem', width: '19rem', ml: 'auto' }}
      slotProps={{ input: { 'aria-label': 'Ask what an agent would ask', maxLength: 300 } }}
    />
  );
}
