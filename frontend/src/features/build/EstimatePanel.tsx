import Typography from '@mui/material/Typography';
import type { AvailableRepository, EstimateAnswer, Settings } from 'shared/api';
import { LoadFailed, Loading } from '../../components/PageState.tsx';
import { useApi } from '../../hooks/useApi.ts';
import { ConfirmBuild } from './ConfirmBuild.tsx';

export function EstimatePanel({ repository }: { repository: AvailableRepository }) {
  const answer = useApi<EstimateAnswer>(
    `/repositories/available/${repository.githubId}/estimate`,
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
      <Typography variant="h2" sx={{ mb: '1rem', overflowWrap: 'anywhere' }}>
        {repository.name}
      </Typography>
      {estimate && settings.data ? (
        <ConfirmBuild estimate={estimate} settings={settings.data} />
      ) : error ? (
        <LoadFailed inset={false} title="The estimate didn’t load" error={error} onRetry={retry} />
      ) : (
        <Loading inset={false}>
          Copying the code to count its lines. Large repositories take a few minutes.
        </Loading>
      )}
    </>
  );
}
