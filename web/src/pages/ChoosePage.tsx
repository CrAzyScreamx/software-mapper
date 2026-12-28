import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { Link } from 'react-router-dom';
import type { AvailableRepository } from 'shared/api';
import { Hidden } from '../components/Hidden.tsx';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading, PageState } from '../components/PageState.tsx';
import { useApi } from '../hooks/useApi.ts';
import { money, number } from '../lib/format.ts';
import { paths } from '../lib/paths.ts';

export function ChoosePage() {
  const { data, error, reload } = useApi<AvailableRepository[]>('/repositories/available');
  return (
    <>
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
              Open Settings
            </Button>
          }
        >
          GitHub doesn’t let this app read any other repository. You can choose more in Settings.
        </PageState>
      )}
      {data && data.length > 0 && (
        <Box sx={{ p: '1rem 1.4rem' }}>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: '40%' }}>Repository</TableCell>
                <TableCell align="right" sx={{ width: '20%' }}>
                  Lines of code
                </TableCell>
                <TableCell align="right" sx={{ width: '22%' }}>
                  Estimated cost
                </TableCell>
                <TableCell align="right" sx={{ width: '18%', position: 'relative' }}>
                  <Hidden>Action</Hidden>
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map(({ githubId, name, lines, cost }) => (
                <TableRow key={githubId}>
                  <TableCell component="th" scope="row" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {name}
                  </TableCell>
                  <TableCell align="right">{number(lines)}</TableCell>
                  <TableCell align="right">About {money(cost)}</TableCell>
                  <TableCell align="right">
                    <Button component={Link} to={paths.confirm(githubId)} aria-label={`Choose ${name}`}>
                      Choose
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
    </>
  );
}
