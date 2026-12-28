import Button from '@mui/material/Button';
import { Link, useParams } from 'react-router-dom';
import type { EstimateAnswer, Settings } from 'shared/api';
import { PageHeader } from '../components/PageHeader.tsx';
import { LoadFailed, Loading } from '../components/PageState.tsx';
import { ConfirmBuild } from '../features/build/ConfirmBuild.tsx';
import { useApi } from '../hooks/useApi.ts';

export function ConfirmPage() {
  const { githubId = '' } = useParams();
  const answer = useApi<EstimateAnswer>(
    `/repositories/available/${encodeURIComponent(githubId)}/estimate`,
    // After a failure the next request would copy the code again, so that waits for the owner.
    ({ state }, error) => (state === 'counting' && !error ? 2_000 : null),
  );
  const estimate = answer.data?.state === 'ready' ? answer.data.estimate : null;
  const settings = useApi<Settings>('/settings');
  const error = answer.error ?? settings.error;
  const retry = () => {
    answer.reload();
    settings.reload();
  };
  return (
    <>
      <PageHeader title={estimate?.name ?? 'Map a repository'}>
        <Button component={Link} to="/new" sx={{ ml: 'auto' }}>
          Choose another
        </Button>
      </PageHeader>
      {estimate && settings.data ? (
        <ConfirmBuild key={githubId} estimate={estimate} settings={settings.data} />
      ) : error ? (
        <LoadFailed title="The estimate didn’t load" error={error} onRetry={retry} />
      ) : (
        <Loading>Copying the code to count its lines. Large repositories take a few minutes.</Loading>
      )}
    </>
  );
}
