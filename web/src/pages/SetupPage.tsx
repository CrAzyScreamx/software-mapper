import { zodResolver } from '@hookform/resolvers/zod';
import Button from '@mui/material/Button';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Field } from '../components/Field.tsx';
import { Welcome } from '../features/welcome/Welcome.tsx';
import { useAction } from '../hooks/useAction.ts';
import { api } from '../lib/api.ts';

type GitHubForm = { postUrl: string; manifest: string; state: string };

const schema = z.object({ code: z.string().trim().min(1, 'Enter the code first.') });

export function SetupPage() {
  const [github, setGithub] = useState<GitHubForm | null>(null);
  const { busy, error, run } = useAction();
  const { register, handleSubmit, formState } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { code: '' },
  });
  const check = handleSubmit((values) => {
    run(async () => {
      setGithub(await api.post<GitHubForm>('/setup', values));
    });
  });

  if (github)
    return (
      <Welcome
        title="Set up"
        sentence="Now create the GitHub App. It can only read code, and you choose which repositories."
      >
        <form method="post" action={github.postUrl}>
          <input type="hidden" name="manifest" value={github.manifest} />
          <Button variant="contained" type="submit" autoFocus>
            Create on GitHub
          </Button>
        </form>
      </Welcome>
    );
  return (
    <Welcome title="Set up" sentence="Enter the setup code from the server log to become the owner.">
      <form onSubmit={(event) => void check(event)} noValidate>
        <Field
          id="code"
          label="Setup code"
          field={register('code')}
          error={formState.errors.code?.message ?? error}
        />
        <Button variant="contained" type="submit" disabled={busy}>
          Continue
        </Button>
      </form>
    </Welcome>
  );
}
