import Box from '@mui/material/Box';
import type { Component, System } from 'shared/api';
import { clamp } from '../../lib/clamp.ts';
import { number } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { GoToDetails } from './Node.tsx';

type Props = {
  system: System;
  components: Component[];
  selected: boolean;
  near: boolean;
  onPick: () => void;
};

export function SystemCard({ system, components, selected, near, onPick }: Props) {
  const quiet = selected ? color.ink : color.light;
  return (
    <>
      <Box
        component="button"
        type="button"
        lang="en"
        aria-pressed={selected}
        onClick={onPick}
        sx={{
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: '.5rem',
          width: '100%',
          height: '100%',
          p: selected ? 'calc(1rem - 1px)' : '1rem',
          font: 'inherit',
          color: color.ink,
          textAlign: 'left',
          overflow: 'hidden',
          overflowWrap: 'break-word',
          cursor: 'pointer',
          borderRadius: '3px',
          border: `${selected ? 2 : 1}px solid ${selected || near ? color.accent : color.edge}`,
          background: selected ? color.main : color.dark,
          '&:not([aria-pressed="true"]):hover': { borderColor: color.light },
        }}
      >
        <Box
          component="span"
          title={system.name}
          sx={{ fontWeight: 700, fontSize: '1.125em', ...clamp(2), flex: 'none', hyphens: 'auto' }}
        >
          {system.name}
        </Box>
        <Box component="span" sx={{ color: quiet, ...clamp(4), flex: 'none' }}>
          {system.explanation}
        </Box>
        <Box
          component="span"
          sx={{ display: 'flex', flexDirection: 'column', gap: '.3rem', mt: 'auto', fontWeight: 700 }}
        >
          {components.map((component) => (
            <Box
              component="span"
              key={component.id}
              title={component.name}
              sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {component.name}
            </Box>
          ))}
        </Box>
        <Box component="span" sx={{ color: quiet }}>
          {number(components.reduce((sum, component) => sum + component.lines, 0))} lines
        </Box>
      </Box>
      {selected && <GoToDetails />}
    </>
  );
}
