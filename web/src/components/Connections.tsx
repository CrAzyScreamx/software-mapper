import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { color } from '../lib/palette.ts';

/** `to` is left out when the part can't be opened. */
export type Target = { key: string; name: string; to?: string | undefined };

export const Fact = ({
  label,
  width = '7rem',
  line,
  children,
}: {
  label: string;
  width?: string;
  line?: 'solid' | 'dashed';
  children: ReactNode;
}) => (
  <Box
    sx={{
      display: 'grid',
      gridTemplateColumns: `${width} minmax(0, 1fr)`,
      lineHeight: '1.7rem',
      mt: '.35rem',
    }}
  >
    <Box
      component="span"
      sx={{ display: 'flex', alignItems: 'center', alignSelf: 'start', gap: '.6rem', color: color.light }}
    >
      {line && (
        <svg aria-hidden="true" viewBox="0 0 20 4" style={{ width: '1.4em', height: '.3em' }}>
          <path
            d="M0 2H20"
            stroke={color.accent}
            strokeWidth="2.5"
            strokeDasharray={line === 'dashed' ? '5 4' : undefined}
          />
        </svg>
      )}
      {label}
    </Box>
    <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
      {children}
    </Box>
  </Box>
);

const Targets = ({ items }: { items: Target[] }) =>
  items.length === 0 ? (
    <Box component="span" sx={{ color: color.mute }}>
      Nothing
    </Box>
  ) : (
    <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', gap: '0 .9rem' }}>
      {items.map((item) =>
        item.to ? (
          <Link key={item.key} component={RouterLink} to={item.to}>
            {item.name}
          </Link>
        ) : (
          <span key={item.key}>{item.name}</span>
        ),
      )}
    </Box>
  );

type Props = { uses: Target[]; usedBy: Target[]; legend?: boolean; width?: string };

export const Connections = ({ uses, usedBy, legend = false, width = '7rem' }: Props) => (
  <>
    <Fact label="Uses" width={width} {...(legend && { line: 'solid' as const })}>
      <Targets items={uses} />
    </Fact>
    <Fact label="Used by" width={width} {...(legend && { line: 'dashed' as const })}>
      <Targets items={usedBy} />
    </Fact>
  </>
);
