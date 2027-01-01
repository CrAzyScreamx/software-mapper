import { zodResolver } from '@hookform/resolvers/zod';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MuiLink from '@mui/material/Link';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useEffect, useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import type { Estimate, Repository, Settings, StartBuild } from 'shared/api';
import { z } from 'zod';
import { Fact } from '../../components/Connections.tsx';
import { Field } from '../../components/Field.tsx';
import { Problem } from '../../components/Problem.tsx';
import { useAction } from '../../hooks/useAction.ts';
import { useShell } from '../../hooks/useShell.ts';
import { amount } from '../../lib/amount.ts';
import { api } from '../../lib/api.ts';
import { money, monthName, number, weekly } from '../../lib/format.ts';
import { color } from '../../lib/palette.ts';
import { paths } from '../../lib/paths.ts';
import { mono } from '../../theme.ts';

/** More than one step can cost, so a stopped build always gets further. The server checks the same. */
const LEAST = 0.5;
const schema = z.object({
  limit: amount.refine(
    (text) => Number(text) >= LEAST,
    `Enter at least ${money(LEAST)}. A lower limit can stop the build before its first step.`,
  ),
});

type Props = { estimate: Estimate; settings: Settings };

export function ConfirmBuild({ estimate, settings: { claude, spending } }: Props) {
  const { reloadRepositories } = useShell();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const { register, handleSubmit, control, formState } = useForm({
    resolver: zodResolver(schema),
    mode: 'onChange',
    // A little above the estimate, in whole dollars.
    defaultValues: { limit: Math.ceil(estimate.cost + 0.25).toFixed(2) },
  });
  const limit = Number(useWatch({ control, name: 'limit' }));
  const low = limit > 0 && limit < estimate.cost;
  const left = Math.max(0, spending.limit - spending.spent);
  const build = (values: { limit: string }) => {
    run(async () => {
      const body: StartBuild = { githubId: estimate.githubId, limit: Number(values.limit) };
      const repository = await api.post<Repository>('/repositories', body);
      reloadRepositories();
      // The owner may have gone somewhere else by now.
      if (open.current) await navigate(paths.build(repository.id));
    });
  };
  const using =
    claude.active === 'subscription'
      ? 'Claude subscription'
      : claude.active === 'apiKey'
        ? `API key ending in ${claude.apiKeyEnding}`
        : 'Not connected';
  return (
    <>
      <form onSubmit={(event) => void handleSubmit(build)(event)} noValidate>
        <Box sx={{ fontSize: '1.875rem', fontWeight: 700, lineHeight: 1.2 }}>
          About {money(estimate.cost)}
        </Box>
        <Typography sx={{ m: '.25rem 0 1.5rem', color: color.light }}>
          to map {number(estimate.lines)} lines of code
        </Typography>
        <Field
          id="cap"
          label="Spending limit ($)"
          decimal
          maxWidth="16.25rem"
          field={register('limit')}
          error={formState.errors.limit?.message}
          hint={
            low
              ? 'This is below the estimate. If the build stops early, the finished part is saved.'
              : 'The build stops at this amount and keeps what is finished.'
          }
        />
        <Fact label="Claude" width="9rem">
          <Box component="span" sx={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
            <Box component="span" sx={{ textAlign: 'right' }}>
              {using}
              {claude.active === 'subscription' && claude.weeklyUse !== null && (
                <Box component="span" sx={{ display: 'block', color: color.light }}>
                  {weekly(claude.weeklyUse)}
                </Box>
              )}
            </Box>
            <MuiLink component={Link} to="/settings" underline="always">
              {claude.active ? 'Change' : 'Connect'}
            </MuiLink>
          </Box>
        </Fact>
        <Fact label={`Spent in ${monthName(spending.month)}`} width="9rem">
          <Box component="span" sx={{ display: 'block', textAlign: 'right' }}>
            {money(spending.spent)} of {money(spending.limit)}
          </Box>
        </Fact>
        {left < estimate.cost && (
          <Typography sx={{ mt: '1rem' }}>
            {money(left)} is left of this month’s limit of {money(spending.limit)}, so the build will probably
            stop early.{' '}
            <MuiLink component={Link} to="/settings#spending" underline="always">
              Change the monthly limit
            </MuiLink>
          </Typography>
        )}
        <Button
          variant="contained"
          type="submit"
          disabled={busy || !claude.active || estimate.lines === 0}
          sx={{ mt: '1.5rem' }}
        >
          Build map
        </Button>
        {!claude.active && (
          <Typography sx={{ mt: '.6rem', color: color.light }}>
            Connect Claude first. Builds need it to explain the code.
          </Typography>
        )}
        <Problem>{error}</Problem>
      </form>
      <Table sx={{ mt: '1.75rem' }}>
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
                sx={{ fontFamily: mono, fontSize: '.94rem', overflowWrap: 'anywhere' }}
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
      <Typography sx={{ mt: '.875rem', color: color.light }}>
        Files that hold secrets are skipped and never sent to Claude.
      </Typography>
    </>
  );
}
