import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { useEffect, useState } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import type { Session } from 'shared/api';
import { LoadFailed, Loading } from './components/PageState.tsx';
import { useApi } from './hooks/useApi.ts';
import { SESSION_ENDED, SIGNED_OUT } from './lib/api.ts';
import { color } from './lib/palette.ts';
import { routes } from './routes.tsx';
import { SetupPage } from './pages/SetupPage.tsx';
import { SignInPage } from './pages/SignInPage.tsx';

const router = createBrowserRouter(routes);

/** Over the open page, which may hold text that isn't saved yet. */
const SignInAgain = () => (
  <Box
    role="alert"
    sx={{
      position: 'fixed',
      zIndex: 1,
      left: 0,
      right: 0,
      bottom: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '1rem',
      p: '.8rem 1.4rem',
      background: color.raise,
      borderTop: `1px solid ${color.accent}`,
    }}
  >
    You are signed out. Sign in again in a new tab, then continue here.
    <Button variant="contained" href="/api/auth/login" target="_blank" rel="noreferrer">
      Sign in
    </Button>
  </Box>
);

export function App() {
  const [left, setLeft] = useState<'chosen' | 'ended' | null>(null);
  const {
    data: session,
    error,
    reload,
  } = useApi<Session>('/session', ({ state }) => (state === 'signedOut' && left === 'ended' ? 3_000 : null));
  useEffect(() => {
    const signedOut = () => {
      setLeft('chosen');
      reload();
    };
    const ended = () => {
      // Answers still on their way when the owner signs out are refused too.
      setLeft((old) => old ?? 'ended');
      reload();
    };
    window.addEventListener(SIGNED_OUT, signedOut);
    window.addEventListener(SESSION_ENDED, ended);
    return () => {
      window.removeEventListener(SIGNED_OUT, signedOut);
      window.removeEventListener(SESSION_ENDED, ended);
    };
  }, [reload]);

  if (!session)
    return error ? (
      <LoadFailed title="Software Mapper didn’t load" error={error} onRetry={reload} />
    ) : (
      <Loading />
    );
  if (session.state === 'setup') return <SetupPage />;
  const signedOut = session.state === 'signedOut';
  if (signedOut && left !== 'ended') return <SignInPage />;
  return (
    <>
      <RouterProvider router={router} />
      {signedOut && <SignInAgain />}
    </>
  );
}
