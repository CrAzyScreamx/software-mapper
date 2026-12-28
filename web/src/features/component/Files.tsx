import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputBase from '@mui/material/InputBase';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import type { FileDetail, FilePage } from 'shared/api';
import { Code } from '../../components/Code.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useApi } from '../../hooks/useApi.ts';
import { number, shortNames } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { mono } from '../../theme.ts';

/** For what appears in place of the button that was just used. */
const focus = (element: HTMLElement | null) => element?.focus();

function FileList({ files, takeFocus = false }: { files: FileDetail[]; takeFocus?: boolean }) {
  const names = shortNames(files.map(({ path }) => path));
  return files.map((file, i) => (
    <Box component="section" key={file.id} sx={{ mb: '1.8rem' }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '1rem' }}>
        <Typography
          component="h2"
          title={file.path}
          {...(takeFocus && i === 0 && { tabIndex: -1, ref: focus })}
          sx={{ fontFamily: mono, fontSize: '1rem', minWidth: 0, overflowWrap: 'anywhere' }}
        >
          {names[i]}
        </Typography>
        <Box component="span" sx={{ ml: 'auto', flex: 'none', color: color.light }}>
          {number(file.lines)} lines
        </Box>
      </Box>
      <Typography sx={{ mt: '.2rem', color: color.light, overflowWrap: 'anywhere' }}>
        {file.explanation}
      </Typography>
      {file.snippet && <Code snippet={file.snippet} sx={{ mt: '.6rem' }} />}
    </Box>
  ));
}

type PagesProps = {
  path: string;
  version: string | undefined;
  q?: string;
  after?: string;
  /** Files that are on the page already. */
  shown?: FileDetail[];
  takeFocus?: boolean;
};

/** One page of files. The next one appears below it when asked for. */
function Pages({ path, version, q = '', after = '', shown = [], takeFocus = false }: PagesProps) {
  const [more, setMore] = useState(false);
  const search = new URLSearchParams({ ...(q && { q }), ...(after && { after }) });
  const { data, error, reload } = useApi<FilePage>(`${path}?${search}`, undefined, version);
  if (!data)
    return error ? (
      <>
        <Problem>{error}</Problem>
        <Button onClick={reload}>Try again</Button>
      </>
    ) : (
      <Typography role="status" sx={{ color: color.light }}>
        Loading…
      </Typography>
    );
  const files = data.files.filter(({ id }) => !shown.some((file) => file.id === id));
  return (
    <>
      <FileList files={files} takeFocus={takeFocus} />
      {q && !after && files.length === 0 && (
        <Typography role="status" sx={{ color: color.light }}>
          No path contains “{q}”.
        </Typography>
      )}
      {data.next &&
        (more ? (
          <Pages path={path} version={version} q={q} after={data.next} shown={shown} takeFocus />
        ) : (
          <Button
            variant="outlined"
            onClick={() => {
              setMore(true);
            }}
          >
            Show more files
          </Button>
        ))}
    </>
  );
}

type Props = { path: string; version: string | undefined; first: FileDetail[]; count: number };

/** The component brings its first files. The others are read when they are asked for. */
export function Files({ path, version, first, count }: Props) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      // After the filter, the list starts again. Opening the next files would take focus from the filter.
      if (text.trim()) setMore(false);
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);
  if (count === 0) return <Typography sx={{ color: color.light }}>This component has no files.</Typography>;
  return (
    <>
      {count > first.length && (
        <InputBase
          type="search"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          placeholder="Filter by path"
          slotProps={{ input: { 'aria-label': 'Filter files by path', maxLength: 300 } }}
          sx={{ mb: '1.4rem' }}
        />
      )}
      {q ? (
        <Pages key={q} path={path} version={version} q={q} />
      ) : (
        <>
          <FileList files={first} />
          {more ? (
            <Pages path={path} version={version} shown={first} takeFocus />
          ) : (
            count > first.length && (
              <Button
                variant="outlined"
                onClick={() => {
                  setMore(true);
                }}
              >
                Show more of the {number(count)} files
              </Button>
            )
          )}
        </>
      )}
    </>
  );
}
