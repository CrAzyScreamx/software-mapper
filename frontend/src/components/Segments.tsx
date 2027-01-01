import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { color } from '../lib/palette.ts';

type Props<T extends string> = {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
  /** One box, for on top of the map. */
  joined?: boolean;
};

const joinedStyle = {
  gap: 0,
  border: `1px solid ${color.edge}`,
  borderRadius: '3px',
  overflow: 'hidden',
  '& .MuiToggleButton-root': {
    height: '2.375rem',
    p: '0 1rem',
    border: '0 !important',
    borderRadius: '0 !important',
    background: color.dark,
    '&:focus-visible': { outlineOffset: '-4px' },
  },
  '& .MuiToggleButton-root + .MuiToggleButton-root': { borderLeft: `1px solid ${color.edge} !important` },
};

export function Segments<T extends string>({ label, value, options, onChange, joined = false }: Props<T>) {
  return (
    <ToggleButtonGroup
      exclusive
      aria-label={label}
      {...(joined && { sx: joinedStyle })}
      value={value}
      onChange={(_, next: T | null) => {
        if (next) onChange(next);
      }}
    >
      {(Object.entries(options) as [T, string][]).map(([key, text]) => (
        <ToggleButton key={key} value={key}>
          {text}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
