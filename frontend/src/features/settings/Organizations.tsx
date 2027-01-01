import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { Settings } from 'shared/api';
import { color } from '../../lib/palette.ts';
import { Note } from './Note.tsx';

/** The owner's organizations, each with the way to add it. GitHub asks which of its repositories the app may read. */
export function Organizations({ github }: { github: Settings['github'] }) {
  const { organizations, visibilityUrl } = github;
  return (
    <div>
      <Typography variant="h3" sx={{ pb: '.625rem', borderBottom: `1px solid ${color.rule}` }}>
        Organizations
      </Typography>
      {visibilityUrl !== null && (
        <Box sx={{ pt: '1rem' }}>
          <Note>
            Your GitHub App is private, so GitHub allows it only on your own account. Make it public to add
            organizations. Others can then install it too, but their repositories never show up here.
          </Note>
          <Button
            variant="contained"
            href={visibilityUrl}
            target="_blank"
            rel="noreferrer"
            sx={{ mb: '1rem' }}
          >
            Make public on GitHub
          </Button>
        </Box>
      )}
      {organizations.map(({ name, admin, connected, installUrl }) => (
        <Box
          key={name}
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr) 6rem',
            alignItems: 'center',
            columnGap: '1rem',
            minHeight: '3.25rem',
            py: '.375rem',
            borderBottom: `1px solid ${color.rule}`,
          }}
        >
          <Box component="span" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
            {name}
          </Box>
          <Box component="span" sx={{ color: color.light }}>
            {connected ? 'Added' : admin ? 'Not added' : 'An owner has to approve'}
          </Box>
          {!connected && visibilityUrl === null && (
            <Button
              href={installUrl}
              aria-label={`${admin ? 'Add' : 'Ask to add'} ${name}`}
              sx={{ pr: 0, justifySelf: 'end' }}
            >
              {admin ? 'Add' : 'Ask to add'}
            </Button>
          )}
        </Box>
      ))}
      <Typography sx={{ mt: '1rem', color: color.light }}>
        {visibilityUrl === null
          ? 'GitHub may not name every organization here. Its own page shows all of yours.'
          : 'Made it public? Then check again.'}
      </Typography>
      <Box sx={{ display: 'flex', gap: '1.25rem', mt: '.625rem' }}>
        {/* GitHub leaves out organizations that don't have the app yet, so its page is the sure way. */}
        {visibilityUrl === null && <Link href={github.installUrl}>Add another organization</Link>}
        {/* Signing in again reads the organizations anew. */}
        <Link href="/api/auth/login">Check again</Link>
      </Box>
    </div>
  );
}
