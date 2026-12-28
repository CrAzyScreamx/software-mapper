import { useEffect } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import type { Session } from 'shared/api';
import { LoadFailed, Loading } from './components/PageState.tsx';
import { useApi } from './hooks/useApi.ts';
import { SIGNED_OUT } from './lib/api.ts';
import { routes } from './routes.tsx';
import { SetupPage } from './pages/SetupPage.tsx';
import { SignInPage } from './pages/SignInPage.tsx';

const router = createBrowserRouter(routes);

export function App() {
  const { data: session, error, reload } = useApi<Session>('/session');
  useEffect(() => {
    window.addEventListener(SIGNED_OUT, reload);
    return () => {
      window.removeEventListener(SIGNED_OUT, reload);
    };
  }, [reload]);

  if (!session)
    return error ? (
      <LoadFailed title="Software Mapper didn’t load" error={error} onRetry={reload} />
    ) : (
      <Loading />
    );
  if (session.state === 'setup') return <SetupPage />;
  if (session.state === 'signedOut') return <SignInPage />;
  return <RouterProvider router={router} />;
}
