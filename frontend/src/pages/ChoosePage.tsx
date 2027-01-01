import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MuiLink from '@mui/material/Link';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AvailableRepository } from 'shared/api';
import { Drawer } from '../components/Drawer.tsx';
import { Hidden } from '../components/Hidden.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading, PageState } from '../components/PageState.tsx';
import { Row } from '../components/Row.tsx';
import { EstimatePanel } from '../features/build/EstimatePanel.tsx';
import { useApi } from '../hooks/useApi.ts';
import { money, number } from '../lib/format.ts';
import { color } from '../lib/palette.ts';

const columns = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) 7rem 9rem 1rem',
  alignItems: 'center',
  columnGap: '1.25rem',
  minHeight: '3.25rem',
};
const right = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' };

export function ChoosePage() {
  const { data, error, reload } = useApi<AvailableRepository[]>('/repositories/available');
  const [search, setSearch] = useSearchParams();
  const wanted = search.get('repository');
  const open = data?.find(({ githubId }) => String(githubId) === wanted);
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <PageHeader title="Map a repository" />
      {!data &&
        (error ? (
          <LoadFailed title="Repositories didn’t load" error={error} onRetry={reload} />
        ) : (
          <Loading>Asking GitHub for your repositories…</Loading>
        ))}
      {data?.length === 0 && (
        <PageState
          title="No repositories to map"
          action={
            <Button variant="contained" component={Link} to="/settings#github">
              Change GitHub access
            </Button>
          }
        >
          GitHub doesn’t let this app read any other repository. You can choose more in Settings.
        </PageState>
      )}
      {data && data.length > 0 && (
        <Drawer
          open={!!open}
          onClose={() => {
            setSearch({}, { replace: true });
          }}
          label="Build a map"
          width="32.5rem"
          content={last && <EstimatePanel key={last.githubId} repository={last} />}
        >
          <Box
            aria-hidden="true"
            sx={{
              ...columns,
              minHeight: '2.5rem',
              p: '0 1.25rem',
              color: color.light,
              borderBottom: `1px solid ${color.edge}`,
            }}
          >
            <span>Repository</span>
            <Box sx={right}>Lines of code</Box>
            <Box sx={right}>Estimated cost</Box>
          </Box>
          {data.map((one) => (
            <Row
              key={one.githubId}
              open={one === open}
              onClick={() => {
                setSearch(one === open ? {} : { repository: String(one.githubId) }, { replace: true });
              }}
              sx={columns}
            >
              <Box component="span" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                {one.name}
              </Box>
              <Box component="span" sx={{ ...right, position: 'relative' }}>
                {number(one.lines)}
                <Hidden> lines of code</Hidden>
              </Box>
              <Box component="span" sx={right}>
                About {money(one.cost)}
              </Box>
            </Row>
          ))}
          <Box sx={{ p: '1.5rem 1.25rem' }}>
            Missing a repository?{' '}
            <MuiLink component={Link} to="/settings#github" underline="always">
              Change GitHub access
            </MuiLink>
          </Box>
        </Drawer>
      )}
    </Box>
  );
}
