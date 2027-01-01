import Box from '@mui/material/Box';
import type { Lookup } from 'shared/api';
import { Row } from '../../components/Row.tsx';
import { ago } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';

type Props = { lookup: Lookup; open: boolean; onClick: () => void };

export function LookupRow({ lookup, open, onClick }: Props) {
  const quiet = open ? color.ink : color.light;
  return (
    <Row
      open={open}
      onClick={onClick}
      sx={{
        gridTemplateColumns: 'minmax(0, 1fr) 1rem',
        columnGap: '1.25rem',
        alignItems: 'center',
        minHeight: '4.25rem',
        py: '.625rem',
      }}
    >
      <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        <Box component="span" sx={{ display: 'block', fontWeight: 700 }}>
          {lookup.question}
        </Box>{' '}
        <Box
          component="span"
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: '1rem',
            fontSize: '.94em',
            fontWeight: 400,
            color: quiet,
          }}
        >
          <Box component="span" sx={{ ...(!lookup.answer && !open && { color: color.accent }) }}>
            {lookup.answer?.name ?? 'No answer'}
          </Box>{' '}
          <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
            {ago(lookup.askedAt)}
          </Box>
        </Box>
      </Box>
    </Row>
  );
}
