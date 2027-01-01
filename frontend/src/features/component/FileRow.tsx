import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useId, useState } from 'react';
import type { FileDetail } from 'shared/api';
import { Code } from '../../components/Code.tsx';
import { Icon } from '../../components/Icon.tsx';
import { number } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { mono } from '../../theme.ts';

type Props = {
  file: FileDetail;
  name: string;
  startsOpen: boolean;
  /** This row appeared in place of the button that was just used. */
  takeFocus: boolean;
};

/** Its code slides open on a click. */
export function FileRow({ file, name, startsOpen, takeFocus }: Props) {
  const [open, setOpen] = useState(startsOpen);
  const id = useId();
  return (
    <Box
      sx={{
        borderBottom: `1px solid ${color.rule}`,
        '&:first-of-type': { borderTop: `1px solid ${color.edge}` },
      }}
    >
      <ButtonBase
        autoFocus={takeFocus}
        disabled={!file.snippet}
        aria-expanded={open}
        aria-controls={id}
        title={file.path}
        onClick={() => {
          setOpen(!open);
        }}
        sx={{
          display: 'grid',
          gridTemplateColumns: '1rem minmax(0, 1fr) auto',
          columnGap: '1.125rem',
          alignItems: 'center',
          width: '100%',
          minHeight: '4.5rem',
          p: '.625rem .25rem',
          textAlign: 'left',
          '&:hover': { background: color.dark },
          '&:focus-visible': { outlineOffset: '-3px' },
        }}
      >
        <Box
          component="span"
          sx={{ display: 'flex', color: color.light, transition: 'transform .24s' }}
          style={{ transform: open ? 'rotate(90deg)' : 'none', opacity: file.snippet ? 1 : 0 }}
        >
          <Icon shape="right" />
        </Box>
        <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <Box component="span" sx={{ display: 'block', fontFamily: mono, fontWeight: 700 }}>
            {name}
          </Box>{' '}
          <Box component="span" sx={{ color: color.light }}>
            {file.explanation}
          </Box>
        </Box>{' '}
        <Box component="span" sx={{ color: color.light, whiteSpace: 'nowrap' }}>
          {number(file.lines)} lines
        </Box>
      </ButtonBase>
      {file.snippet && (
        <Box
          id={id}
          sx={{ display: 'grid', transition: 'grid-template-rows .24s, visibility 0s' }}
          style={{
            gridTemplateRows: open ? '1fr' : '0fr',
            visibility: open ? 'visible' : 'hidden',
            transitionDelay: open ? '0s' : '0s, .24s',
          }}
        >
          <Box sx={{ minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
            <Code snippet={file.snippet} sx={{ mb: '1rem' }} />
          </Box>
        </Box>
      )}
    </Box>
  );
}
