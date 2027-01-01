import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useReactFlow, type Viewport } from '@xyflow/react';
import { Icon } from '../../components/Icon.tsx';
import { color } from '../../lib/palette.ts';

const SMOOTH = { duration: 200 };

export function Controls({ whole }: { whole: Viewport }) {
  const flow = useReactFlow();
  const buttons = [
    { name: 'Zoom in', shape: 'plus', run: () => flow.zoomIn(SMOOTH) },
    { name: 'Zoom out', shape: 'minus', run: () => flow.zoomOut(SMOOTH) },
    { name: 'Show the whole map', shape: 'whole', run: () => flow.setViewport(whole, SMOOTH) },
  ] as const;
  return (
    <Box
      sx={{
        position: 'absolute',
        left: '.75rem',
        bottom: '1rem',
        display: 'flex',
        border: `1px solid ${color.edge}`,
        borderRadius: '3px',
        background: color.dark,
        overflow: 'hidden',
      }}
    >
      {buttons.map(({ name, shape, run }) => (
        <ButtonBase
          key={name}
          aria-label={name}
          title={name}
          onClick={() => void run()}
          sx={{
            width: '2.5rem',
            height: '2.375rem',
            color: color.light,
            '& + &': { borderLeft: `1px solid ${color.edge}` },
            '&:hover': { color: color.ink, background: color.rule },
            '&:focus-visible': { outlineOffset: '-4px' },
          }}
        >
          <Icon shape={shape} />
        </ButtonBase>
      ))}
    </Box>
  );
}
