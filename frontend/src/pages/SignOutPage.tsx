import Button from '@mui/material/Button';
import { Form, Navigate, useActionData } from 'react-router-dom';
import { PageState } from '../components/PageState.tsx';
import { api, messageOf, SIGNED_OUT } from '../lib/api.ts';

/** Returns what went wrong, if anything did. */
export async function signOut(): Promise<string | null> {
  try {
    await api.post('/auth/signout');
    window.dispatchEvent(new Event(SIGNED_OUT));
    return null;
  } catch (error) {
    return messageOf(error);
  }
}

/** Seen only when signing out fails. */
export function SignOutPage() {
  const error = useActionData<typeof signOut>();
  if (!error) return <Navigate replace to="/" />;
  return (
    <PageState
      title="You are still signed in"
      action={
        <Form method="post">
          <Button variant="outlined" type="submit">
            Try again
          </Button>
        </Form>
      }
    >
      {error}
    </PageState>
  );
}
