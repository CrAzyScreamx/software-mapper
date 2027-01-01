import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import { Fragment, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { color } from '../lib/palette.ts';

/** `to` is left out when the part can't be opened. */
export type Target = { key: string; name: string; to?: string | undefined };

type FactProps = { label: string; width?: string; children: ReactNode };

export const Fact = ({ label, width = '4.75rem', children }: FactProps) => (
  <Box
    sx={{
      display: 'grid',
      gridTemplateColumns: `${width} minmax(0, 1fr)`,
      gap: '1rem',
      p: '.4375rem 0',
      borderBottom: `1px solid ${color.rule}`,
    }}
  >
    <Box component="span" sx={{ color: color.light }}>
      {label}
    </Box>
    <Box component="span" sx={{ overflowWrap: 'anywhere' }}>
      {children}
    </Box>
  </Box>
);

const Targets = ({ items }: { items: Target[] }) =>
  items.length === 0 ? (
    <Box component="span" sx={{ color: color.light }}>
      Nothing
    </Box>
  ) : (
    items.map((item, i) => (
      <Fragment key={item.key}>
        {i > 0 && ', '}
        {item.to ? (
          <Link component={RouterLink} to={item.to}>
            {item.name}
          </Link>
        ) : (
          <span>{item.name}</span>
        )}
      </Fragment>
    ))
  );

type Props = { uses: Target[]; usedBy: Target[]; width?: string };

export const Connections = ({ uses, usedBy, ...width }: Props) => (
  <>
    <Fact label="Uses" {...width}>
      <Targets items={uses} />
    </Fact>
    <Fact label="Used by" {...width}>
      <Targets items={usedBy} />
    </Fact>
  </>
);
