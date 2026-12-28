import Button from '@mui/material/Button';
import { Welcome } from '../features/welcome/Welcome.tsx';

export const SignInPage = () => (
  <Welcome title="Sign in" sentence="A map of your code, for you and your agents.">
    <div>
      <Button variant="contained" href="/api/auth/login">
        Continue with GitHub
      </Button>
    </div>
  </Welcome>
);
