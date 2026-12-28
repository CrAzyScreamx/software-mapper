import { useOutletContext, useParams } from 'react-router-dom';
import type { Repository } from 'shared/api';

export type ShellContext = { repositories: Repository[]; reloadRepositories: () => void };

export const useShell = () => useOutletContext<ShellContext>();

/** The repository in the address. `repository` is undefined when it doesn't exist. */
export function useRepository() {
  const shell = useShell();
  const { repositoryId = '' } = useParams();
  return { ...shell, repositoryId, repository: shell.repositories.find(({ id }) => id === repositoryId) };
}
