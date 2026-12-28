import type { RouteObject } from 'react-router-dom';
import { PageState } from './components/PageState.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { Shell } from './pages/Shell.tsx';
import { SignOutPage, signOut } from './pages/SignOutPage.tsx';

const Broken = () => (
  <PageState title="This page stopped working">
    Reload the page. If it happens again, check the server log.
  </PageState>
);

/** `HydrateFallback` shows while the first page's code loads. */
export const routes: RouteObject[] = [
  {
    path: '/',
    Component: Shell,
    HydrateFallback: () => null,
    ErrorBoundary: Broken,
    children: [
      {
        ErrorBoundary: Broken,
        children: [
          { index: true, Component: HomePage },
          { path: 'signout', action: signOut, Component: SignOutPage },
          {
            path: 'new',
            lazy: async () => ({ Component: (await import('./pages/ChoosePage.tsx')).ChoosePage }),
          },
          {
            path: 'new/:githubId',
            lazy: async () => ({ Component: (await import('./pages/ConfirmPage.tsx')).ConfirmPage }),
          },
          {
            path: 'settings',
            lazy: async () => ({ Component: (await import('./pages/SettingsPage.tsx')).SettingsPage }),
          },
          {
            path: 'repositories/:repositoryId',
            lazy: async () => ({ Component: (await import('./pages/MapPage.tsx')).MapPage }),
          },
          {
            path: 'repositories/:repositoryId/build',
            lazy: async () => ({ Component: (await import('./pages/BuildPage.tsx')).BuildPage }),
          },
          {
            path: 'repositories/:repositoryId/lookups',
            lazy: async () => ({ Component: (await import('./pages/LookupsPage.tsx')).LookupsPage }),
          },
          {
            path: 'repositories/:repositoryId/components/:componentId',
            lazy: async () => ({ Component: (await import('./pages/ComponentPage.tsx')).ComponentPage }),
          },
          {
            path: '*',
            element: <PageState title="Page not found">Choose a repository on the left.</PageState>,
          },
        ],
      },
    ],
  },
];
