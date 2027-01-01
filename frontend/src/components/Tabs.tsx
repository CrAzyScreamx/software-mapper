import Box from '@mui/material/Box';
import { Link } from 'react-router-dom';
import { color } from '../lib/palette.ts';

export type Tab = { name: string; to: string; on: boolean };

export const Tabs = ({ label, tabs }: { label: string; tabs: Tab[] }) => (
  <Box component="nav" aria-label={label} sx={{ display: 'flex', gap: '1.75rem', height: '3rem' }}>
    {tabs.map(({ name, to, on }) => (
      <Box
        key={name}
        component={Link}
        to={to}
        {...(on && { 'aria-current': 'page' })}
        sx={{
          display: 'flex',
          alignItems: 'center',
          boxSizing: 'border-box',
          pt: '3px',
          mb: '-1px',
          borderBottom: `3px solid ${on ? color.accent : 'transparent'}`,
          color: on ? color.ink : color.light,
          fontWeight: on ? 600 : 400,
          textDecoration: 'none',
          '&:hover': { color: color.ink },
        }}
      >
        {name}
      </Box>
    ))}
  </Box>
);
