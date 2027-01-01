import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { color } from '../lib/palette.ts';
import { Tabs, type Tab } from './Tabs.tsx';

type Props = {
  title: string;
  /** Beside the title. */
  children?: ReactNode;
  heading?: ReactNode;
  /** At the right end. */
  action?: ReactNode;
  tabs?: Tab[];
};

export function PageHeader({ title, heading, children, action, tabs }: Props) {
  return (
    <Box
      component="header"
      sx={{ flex: 'none', boxSizing: 'border-box', p: '0 2rem', borderBottom: `1px solid ${color.rule}` }}
    >
      <title>{`${title} · Software Mapper`}</title>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: '1.25rem', height: '5rem' }}>
        {heading ?? (
          <Typography variant="h1" noWrap title={title}>
            {title}
          </Typography>
        )}
        {children}
        {action && <Box sx={{ flex: 'none', ml: 'auto' }}>{action}</Box>}
      </Box>
      {tabs && <Tabs label={`${title} pages`} tabs={tabs} />}
    </Box>
  );
}
