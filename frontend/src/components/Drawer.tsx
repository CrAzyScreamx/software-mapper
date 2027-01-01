import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useRef, type ReactNode } from 'react';
import { color } from '../lib/palette.ts';
import { Icon } from './Icon.tsx';

type Props = {
  open: boolean;
  onClose: () => void;
  /** Names the drawer for screen readers. */
  label: string;
  width: string;
  /** Stays while the drawer closes, so that it isn't empty on its way out. */
  content: ReactNode;
  /** The list. Its rows are `Row`s. */
  children: ReactNode;
};

const MOVE = '.28s cubic-bezier(.2, .7, .2, 1)';

/** A list that makes room for a panel at its right side. */
export function Drawer({ open, onClose, label, width, content, children }: Props) {
  const list = useRef<HTMLDivElement>(null);
  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'grid',
        overflow: 'hidden',
        transition: `grid-template-columns ${MOVE}`,
      }}
      style={{ gridTemplateColumns: `minmax(0, 1fr) ${open ? width : '0rem'}` }}
    >
      <Box ref={list} sx={{ minWidth: 0, overflow: 'auto', p: '1.25rem .75rem' }}>
        {children}
      </Box>
      <Box
        component="section"
        aria-label={label}
        sx={{
          position: 'relative',
          minWidth: 0,
          minHeight: 0,
          overflow: 'hidden',
          // Out of reach for the keyboard once it is closed.
          transition: open ? 'none' : 'visibility 0s .28s',
        }}
        style={{ visibility: open ? 'visible' : 'hidden' }}
      >
        <Box
          sx={{
            boxSizing: 'border-box',
            height: '100%',
            overflow: 'auto',
            p: '2rem',
            borderLeft: `1px solid ${color.rule}`,
          }}
          style={{ width }}
        >
          <ButtonBase
            aria-label="Close"
            title="Close"
            onClick={() => {
              list.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
              onClose();
            }}
            sx={{
              float: 'right',
              width: '2.25rem',
              height: '2.25rem',
              m: '-.25rem -.5rem 0 .5rem',
              borderRadius: '3px',
              color: color.light,
              '&:hover': { color: color.ink, background: color.dark },
            }}
          >
            <Icon shape="close" />
          </ButtonBase>
          {content}
        </Box>
      </Box>
    </Box>
  );
}
