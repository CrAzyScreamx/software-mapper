import Button from '@mui/material/Button';
import { Link, useParams } from 'react-router-dom';
import type { Estimate, Settings } from 'shared/api';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading } from '../components/PageState.tsx';
import { ConfirmBuild } from '../features/build/ConfirmBuild.tsx';
import { useApi } from '../hooks/useApi.ts';

export function ConfirmPage() {
  const { githubId = '' } = useParams();
  const estimate = useApi<Estimate>(`/repositories/available/${encodeURIComponent(githubId)}/estimate`);
  const settings = useApi<Settings>('/settings');
  const error = estimate.error ?? settings.error;
  const retry = () => {
    estimate.reload();
    settings.reload();
  };
  return (
    <>
      <PageHeader title={estimate.data?.name ?? 'Map a repository'}>
        <Button component={Link} to="/new" sx={{ ml: 'auto' }}>
          Choose another
        </Button>
      </PageHeader>
      {estimate.data && settings.data ? (
        <ConfirmBuild key={githubId} estimate={estimate.data} claude={settings.data.claude} />
      ) : error ? (
        <LoadFailed title="The estimate didn’t load" error={error} onRetry={retry} />
      ) : (
        <Loading>Copying the code to count its lines. Large repositories take a minute.</Loading>
      )}
    </>
  );
}
