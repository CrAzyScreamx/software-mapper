import Box from '@mui/material/Box';
import type { SxProps } from '@mui/material/styles';
import type { Snippet } from 'shared/api';
import { color } from '../lib/palette.ts';
import { mono } from '../theme.ts';

type Props = { snippet: Snippet; sx?: SxProps };

export function Code({ snippet, sx = {} }: Props) {
  const lines = snippet.code.split('\n');
  const width = `${String(snippet.startLine + lines.length).length + 2.2}ch`;
  return (
    <Box
      tabIndex={0}
      role="region"
      aria-label={`Source code of ${snippet.path}`}
      sx={[
        {
          fontFamily: mono,
          fontSize: '.8rem',
          lineHeight: 1.65,
          p: '.8em 0',
          background: color.ground,
          border: `1px solid ${color.rule}`,
          borderRadius: '3px',
          overflowX: 'auto',
        },
        sx as Record<string, unknown>,
      ]}
    >
      {lines.map((line, i) => (
        <Box key={snippet.startLine + i} sx={{ display: 'flex', width: 'max-content', minWidth: '100%' }}>
          <Box
            component="span"
            sx={{
              flex: 'none',
              minWidth: '3.6em',
              pr: '1em',
              textAlign: 'right',
              color: color.light,
              userSelect: 'none',
            }}
            style={{ width }}
          >
            {snippet.startLine + i}
          </Box>
          <span style={{ whiteSpace: 'pre' }}>{line}</span>
        </Box>
      ))}
    </Box>
  );
}
