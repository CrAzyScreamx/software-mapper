import { zodResolver } from '@hookform/resolvers/zod';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import type { Estimate, Repository, Settings, StartBuild } from 'shared/api';
import { z } from 'zod';
import { Field } from '../../components/Field.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { useShell } from '../../hooks/useShell.ts';
import { amount } from '../../lib/amount.ts';
import { api } from '../../lib/api.ts';
import { money, number } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { paths } from '../../lib/paths.ts';
import { mono } from '../../theme.ts';

const schema = z.object({ limit: amount });

type Props = { estimate: Estimate; claude: Settings['claude'] };

export function ConfirmBuild({ estimate, claude }: Props) {
  const { reloadRepositories } = useShell();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const { register, handleSubmit, control, formState } = useForm({
    resolver: zodResolver(schema),
    mode: 'onChange',
    // Twice the estimate leaves room for a wrong guess.
    defaultValues: { limit: Math.max(1, Math.ceil(estimate.cost * 2)).toFixed(2) },
  });
  const limit = Number(useWatch({ control, name: 'limit' }));
  const low = limit > 0 && limit < estimate.cost;
  const build = handleSubmit((values) => {
    run(async () => {
      const body: StartBuild = { githubId: estimate.githubId, limit: Number(values.limit) };
      const repository = await api.post<Repository>('/repositories', body);
      reloadRepositories();
      await navigate(paths.build(repository.id));
    });
  });
  const using =
    claude.active === 'subscription'
      ? 'Claude subscription'
      : claude.active === 'apiKey'
        ? `API key ending in ${claude.apiKeyEnding}`
        : 'Not connected';
  return (
    <Box
      sx={{ display: 'grid', gridTemplateColumns: '25rem minmax(0, 34rem)', gap: '4rem', p: '1.8rem 1.4rem' }}
    >
      <form onSubmit={(event) => void build(event)} noValidate>
        <Box sx={{ fontSize: '1.7rem', fontWeight: 650, lineHeight: 1.2 }}>About {money(estimate.cost)}</Box>
        <Typography sx={{ m: '.2rem 0 1.8rem', color: color.light }}>
          to map {number(estimate.lines)} lines of code
        </Typography>
        <Field
          id="cap"
          label="Spending limit ($)"
          decimal
          field={register('limit')}
          error={formState.errors.limit?.message}
          {...(low && {
            hint: 'This is below the estimate. If the build stops early, the finished part is saved.',
          })}
        />
        <Box sx={{ mb: '1.8rem' }}>
          <Box sx={{ color: color.light }}>Claude</Box>
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              minHeight: '2.3rem',
            }}
          >
            <span>{using}</span>
            <Button component={Link} to="/settings">
              {claude.active ? 'Change' : 'Connect'}
            </Button>
          </Box>
        </Box>
        <Button variant="contained" type="submit" disabled={busy || !claude.active}>
          Build map
        </Button>
        {!claude.active && (
          <Typography sx={{ mt: '.6rem', color: color.light }}>
            Connect Claude first. Builds need it to explain the code.
          </Typography>
        )}
        <Problem>{error}</Problem>
      </form>
      <div>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: '70%' }}>Folders to read</TableCell>
              <TableCell align="right">Lines</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {estimate.folders.map(({ path, lines }) => (
              <TableRow key={path}>
                <TableCell
                  component="th"
                  scope="row"
                  sx={{ fontFamily: mono, fontSize: '.93rem', overflowWrap: 'anywhere' }}
                >
                  {path}
                </TableCell>
                <TableCell align="right">{number(lines)}</TableCell>
              </TableRow>
            ))}
            {estimate.folders.length === 0 && (
              <TableRow>
                <TableCell colSpan={2}>No TypeScript, JavaScript or Python files were found.</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <Typography sx={{ mt: '1rem', color: color.light }}>
          Files that hold secrets are skipped and never sent to Claude.
        </Typography>
      </div>
    </Box>
  );
}
