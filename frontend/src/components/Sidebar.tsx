import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import { Form, Link, matchPath, useLocation, useNavigation } from 'react-router-dom';
import type { Repository } from 'shared/api';
import { fileName } from '../lib/format.ts';
import { color } from '../lib/palette.ts';
import { paths } from '../lib/paths.ts';
import { statusColor, statusText } from '../lib/status.ts';
import { Icon } from './Icon.tsx';
import { Logo } from './Logo.tsx';
import { Status } from './Status.tsx';

const cut = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const rowStyle = (on: boolean) => ({
  justifyContent: 'flex-start',
  width: '100%',
  height: '2.5rem',
  flex: 'none',
  p: '0 .75rem',
  borderRadius: '3px',
  background: on ? color.main : 'transparent',
  color: on ? color.ink : color.light,
  fontWeight: on ? 600 : 400,
  '&:hover': { color: color.ink, ...(!on && { background: color.dark }) },
});

function RepositoryRow({ repository, on }: { repository: Repository; on: boolean }) {
  const { id, name, status, mappedAt } = repository;
  return (
    <ButtonBase
      component={Link}
      to={mappedAt ? paths.map(id) : paths.build(id)}
      title={name}
      {...(on && { 'aria-current': 'page' })}
      sx={{
        ...rowStyle(on),
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'center',
        height: '4rem',
        lineHeight: 1.5,
        fontWeight: 400,
      }}
    >
      <Box component="span" sx={{ ...cut, maxWidth: '100%', color: color.ink, fontWeight: 700 }}>
        {fileName(name)}
      </Box>{' '}
      <Box component="span" sx={{ display: 'flex', maxWidth: '100%', fontSize: '.94rem' }}>
        <Status status={status} color={on ? color.ink : statusColor[status]}>
          {statusText(repository)}
        </Status>
      </Box>
    </ButtonBase>
  );
}

export function Sidebar({ repositories }: { repositories: Repository[] }) {
  const { pathname } = useLocation();
  const leaving = useNavigation().formAction === '/signout';
  const open = matchPath('/repositories/:id/*', pathname)?.params.id;
  const mapping = pathname === '/new';
  return (
    <Box
      component="nav"
      aria-label="Main"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        boxSizing: 'border-box',
        p: '0 .75rem 1rem',
        borderRight: `1px solid ${color.rule}`,
        position: 'sticky',
        top: 0,
        height: '100vh',
        minWidth: 0,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: '.75rem',
          flex: 'none',
          height: '5rem',
          p: '0 .75rem',
          fontSize: '1.125rem',
          fontWeight: 700,
        }}
      >
        <Logo />
        Software Mapper
      </Box>
      <Box sx={{ p: '.375rem .75rem .625rem', color: color.light }}>Repositories</Box>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
          minHeight: 0,
          overflowY: 'auto',
          m: '-4px',
          p: '4px',
        }}
      >
        {repositories.map((repository) => (
          <RepositoryRow key={repository.id} repository={repository} on={repository.id === open} />
        ))}
      </Box>
      <Button
        variant="outlined"
        component={Link}
        to="/new"
        {...(mapping && { 'aria-current': 'page' })}
        startIcon={<Icon shape="plus" />}
        sx={{
          mt: '.875rem',
          ...(mapping && {
            '&, &:hover': { background: color.main, borderColor: color.main },
          }),
        }}
      >
        Map a repository
      </Button>
      <Box sx={{ mt: 'auto', pt: '.75rem', borderTop: `1px solid ${color.rule}` }}>
        <ButtonBase
          component={Link}
          to="/settings"
          {...(pathname === '/settings' && { 'aria-current': 'page' })}
          sx={rowStyle(pathname === '/settings')}
        >
          Settings
        </ButtonBase>
        {/* A form, so that an open editor can ask about unsaved text, as with every other way out. */}
        <Form method="post" action="/signout">
          <ButtonBase type="submit" disabled={leaving} sx={rowStyle(false)}>
            Sign out
          </ButtonBase>
        </Form>
      </Box>
    </Box>
  );
}
