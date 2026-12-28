import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { Logo } from '../../components/Logo.tsx';
import { Problem } from '../../components/Problem.tsx';
import { color } from '../../lib/palette.ts';
import { ComponentsMap } from '../map/ComponentsMap.tsx';
import { example } from './example.ts';

/** The server sends only a code, so that a link can't put its own words on this page. */
const failures = new Map([
  ['notSetUp', 'Set up the app first.'],
  ['signInEnded', 'This sign-in has ended. Try again.'],
  ['notOwner', 'This GitHub account is not the owner of this server.'],
  ['setupEnded', 'This setup has ended. Restart the server to get a new code.'],
  [
    'organization',
    'Create the app on your own GitHub account, not an organization. A new setup code is in the server log.',
  ],
  ['github', 'GitHub couldn’t be reached, or refused the request. Try again in a moment.'],
  ['server', 'Something went wrong on the server. Its log has the details.'],
]);

type Props = { title: string; sentence: string; children: ReactNode };

/** The page before sign-in. The server sends failures from GitHub's pages back here as `?error=`. */
export function Welcome({ title, sentence, children }: Props) {
  const error = failures.get(new URLSearchParams(window.location.search).get('error') ?? '') ?? '';
  return (
    <Box
      component="main"
      sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 30rem) minmax(0, 1fr)', height: '100vh' }}
    >
      <title>{`${title} · Software Mapper`}</title>
      <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', p: '0 4rem' }}>
        <Box sx={{ fontSize: '1.5rem', lineHeight: 1.5 }}>
          <Logo />
        </Box>
        <Typography
          component="h1"
          sx={{
            m: '.6em 0 .3em',
            fontSize: '2.1rem',
            fontWeight: 650,
            letterSpacing: '-.02em',
            lineHeight: 1.15,
          }}
        >
          Software Mapper
        </Typography>
        <Typography sx={{ mb: '2rem', color: color.light, fontSize: '1.1rem' }}>{sentence}</Typography>
        {children}
        <Box sx={{ mt: '.6rem' }}>
          <Problem>{error}</Problem>
        </Box>
      </Box>
      <Box aria-hidden="true" sx={{ display: 'flex', alignItems: 'center', p: '3rem', minWidth: 0 }}>
        <Box sx={{ width: '100%', height: '76vh' }}>
          <ComponentsMap map={example} selected="payments" />
        </Box>
      </Box>
    </Box>
  );
}
