export type Level = 'systems' | 'components' | 'files';

const base = (repositoryId: string) => `/repositories/${encodeURIComponent(repositoryId)}`;

export const paths = {
  map: (
    repositoryId: string,
    view: { level?: Level | undefined; component?: string | undefined; file?: string | undefined } = {},
  ) => {
    const search = new URLSearchParams(
      Object.entries(view).filter((entry): entry is [string, string] => !!entry[1]),
    );
    return `${base(repositoryId)}${search.size ? `?${search}` : ''}`;
  },
  build: (repositoryId: string) => `${base(repositoryId)}/build`,
  lookups: (repositoryId: string) => `${base(repositoryId)}/lookups`,
  component: (repositoryId: string, id: string) =>
    `${base(repositoryId)}/components/${encodeURIComponent(id)}`,
};

export const repositoryTabs = (repositoryId: string, on?: 'map' | 'lookups') => [
  { name: 'Map', to: paths.map(repositoryId), on: on === 'map' },
  { name: 'Lookups', to: paths.lookups(repositoryId), on: on === 'lookups' },
];

/** The same repository in the API. */
export const apiPath = (repositoryId: string, rest = '') => `${base(repositoryId)}${rest}`;
