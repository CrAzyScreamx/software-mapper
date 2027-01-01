import { Navigate } from 'react-router-dom';
import { useShell } from '../hooks/useShell.ts';
import { paths } from '../lib/paths.ts';

export function HomePage() {
  const { repositories } = useShell();
  const first = repositories.find(({ mappedAt }) => mappedAt) ?? repositories[0];
  return (
    <Navigate replace to={!first ? '/new' : first.mappedAt ? paths.map(first.id) : paths.build(first.id)} />
  );
}
