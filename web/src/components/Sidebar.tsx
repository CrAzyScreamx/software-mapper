import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import type { ReactNode } from 'react';
import { Form, Link, matchPath, useLocation, useNavigation } from 'react-router-dom';
import type { Repository } from 'shared/api';
import { fileName } from '../lib/format.ts';
import { color } from '../lib/palette.ts';
import { paths } from '../lib/paths.ts';
import { Logo } from './Logo.tsx';
import { StatusIcon } from './StatusIcon.tsx';

const itemStyle = (on: boolean, dim: boolean) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '.6rem',
  width: '100%',
  height: '2.15rem',
  flex: 'none',
  p: '0 .6rem',
  borderRadius: '6px',
  background: on ? color.raise : 'transparent',
  color: on ? color.ink : dim ? color.mute : color.light,
  '&:hover': { color: color.ink },
});

type ItemProps = {
  to: string;
  on: boolean;
  dim?: boolean;
  nested?: boolean;
  name: string;
  title?: string;
  children?: ReactNode;
};

const Item = ({ to, on, dim = false, nested = false, name, title = name, children }: ItemProps) => (
  <ButtonBase
    component={Link}
    to={to}
    title={title}
    {...(on && { 'aria-current': 'page' })}
    sx={[itemStyle(on, dim), nested && { pl: '1.6rem' }]}
  >
    <Box
      component="span"
      sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
    >
      {name}
    </Box>
    {children}
  </ButtonBase>
);

export function Sidebar({ repositories }: { repositories: Repository[] }) {
  const { pathname } = useLocation();
  const leaving = useNavigation().formAction === '/signout';
  const open = matchPath('/repositories/:id/*', pathname);
  const page = open?.params['*'] ?? '';
  return (
    <Box
      component="nav"
      aria-label="Main"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: '1px',
        boxSizing: 'border-box',
        p: '.75rem .6rem',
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
          gap: '.6rem',
          flex: 'none',
          height: '2.3rem',
          p: '0 .6rem',
          mb: '1.4rem',
          fontWeight: 650,
        }}
      >
        <Logo />
        Software Mapper
      </Box>
      <Box sx={{ p: '0 .6rem .4rem', color: color.mute }}>Repositories</Box>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: '1px',
          minHeight: 0,
          overflowY: 'auto',
          m: '-3px',
          p: '3px',
        }}
      >
        {repositories.map(({ id, name, status, mappedAt }) => {
          const here = open?.params.id === id;
          return (
            <Box key={id} sx={{ display: 'contents' }}>
              <Item
                to={mappedAt ? paths.map(id) : paths.build(id)}
                on={here && page === 'build'}
                name={fileName(name)}
                title={name}
              >
                <StatusIcon status={status} />
              </Item>
              {here && mappedAt && (
                <>
                  <Item
                    to={paths.map(id)}
                    on={page === '' || page.startsWith('components')}
                    nested
                    name="Map"
                  />
                  <Item to={paths.lookups(id)} on={page === 'lookups'} nested name="Lookups" />
                </>
              )}
            </Box>
          );
        })}
      </Box>
      <Item to="/new" on={pathname.startsWith('/new')} name="Map a repository">
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          stroke="currentColor"
          strokeWidth="1.5"
          style={{ flex: 'none', width: '1em', height: '1em' }}
        >
          <path d="M8 3V13M3 8H13" />
        </svg>
      </Item>
      <Box sx={{ mt: 'auto', pt: '.6rem' }}>
        <Item to="/settings" on={pathname === '/settings'} dim name="Settings" />
        {/* A form, so that an open editor can ask about unsaved text, as with every other way out. */}
        <Form method="post" action="/signout">
          <ButtonBase type="submit" disabled={leaving} sx={itemStyle(false, true)}>
            Sign out
          </ButtonBase>
        </Form>
      </Box>
    </Box>
  );
}
