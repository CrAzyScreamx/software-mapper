import { createPrivateKey, randomBytes, sign } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import type { Settings } from 'shared/api';
import { eq } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import type { Db } from '../db/client.ts';
import { decrypt, encrypt } from '../db/encryption.ts';
import { githubApp, owner, repositories, type Membership } from '../db/schema.ts';
import { env } from '../env.ts';
import { callGitHub, GitHubError } from './client.ts';

export type App = {
  slug: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  webhookSecret: string;
};

const PER_PAGE = 100;

const created = z.object({
  id: z.number().int(),
  slug: z.string().regex(/^[\w-]+$/),
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  webhook_secret: z.string().nullable(),
  pem: z.string().min(1),
  owner: z.object({ id: z.number().int(), login: z.string(), type: z.string() }),
});

const PRIVATE = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const)
  PRIVATE.addSubnet(network, bits);
PRIVATE.addAddress('::1', 'ipv6');
PRIVATE.addSubnet('fc00::', 7, 'ipv6');
PRIVATE.addSubnet('fe80::', 10, 'ipv6');

/** False for addresses that only work on this computer or in a home network. */
export function isPublic(hostname: string): boolean {
  const address = hostname.replace(/^\[|\]$/g, '');
  const version = isIP(address);
  if (version !== 0) return !PRIVATE.check(address, version === 6 ? 'ipv6' : 'ipv4');
  return hostname.includes('.') && !/\.(?:local|localhost)$/.test(hostname);
}

/** What GitHub needs to create the app: read access to code, and pushes if it can reach this server. */
export function appManifest(): string {
  // GitHub refuses the whole app if its webhook address isn't public. Then only the 15-minute check runs.
  const reachable = isPublic(new URL(env.PUBLIC_URL).hostname);
  return JSON.stringify({
    // App names are unique across GitHub.
    name: `Software Mapper ${randomBytes(4).toString('hex')}`,
    url: env.PUBLIC_URL,
    redirect_url: `${env.PUBLIC_URL}/api/github/created`,
    callback_urls: [`${env.PUBLIC_URL}/api/auth/callback`],
    setup_url: `${env.PUBLIC_URL}/api/auth/login`,
    // A private app can't be installed on an organization. listRepositories leaves out what strangers install.
    public: true,
    default_permissions: { contents: 'read' },
    ...(reachable
      ? {
          default_events: ['push'],
          hook_attributes: { url: `${env.PUBLIC_URL}/api/github/webhook`, active: true },
        }
      : {}),
  });
}

/** Trades GitHub's one-time code for the new app's keys, already encrypted, and the account that made it. */
export async function fetchCreatedApp(
  code: string,
): Promise<{ app: typeof githubApp.$inferInsert; owner: z.infer<typeof created>['owner'] }> {
  const answer = await callGitHub(`/app-manifests/${encodeURIComponent(code)}/conversions`, created, {
    method: 'POST',
  });
  return {
    owner: answer.owner,
    app: {
      appId: answer.id,
      slug: answer.slug,
      clientId: answer.client_id,
      clientSecretEncrypted: encrypt(answer.client_secret, 'clientSecretEncrypted'),
      privateKeyEncrypted: encrypt(answer.pem, 'privateKeyEncrypted'),
      // Without a webhook there is no secret. A random one keeps the webhook address closed.
      webhookSecretEncrypted: encrypt(
        answer.webhook_secret ?? randomBytes(32).toString('hex'),
        'webhookSecretEncrypted',
      ),
    },
  };
}

export async function getApp(db: Db): Promise<App | null> {
  const [row] = await db.select().from(githubApp);
  if (row === undefined) return null;
  return {
    slug: row.slug,
    clientId: row.clientId,
    clientSecret: decrypt(row.clientSecretEncrypted, 'clientSecretEncrypted'),
    privateKey: decrypt(row.privateKeyEncrypted, 'privateKeyEncrypted'),
    webhookSecret: decrypt(row.webhookSecretEncrypted, 'webhookSecretEncrypted'),
  };
}

async function requireApp(db: Db): Promise<App> {
  const app = await getApp(db);
  if (app === null) throw new Error('GitHub is not connected yet.');
  return app;
}

export async function getInstallUrl(db: Db): Promise<string> {
  return `${env.GITHUB_URL}/apps/${(await requireApp(db)).slug}/installations/new`;
}

/** Where the owner makes the app public, or null if it is not private. */
export async function getVisibilityUrl(db: Db): Promise<string | null> {
  const { slug } = await requireApp(db);
  try {
    // Without a token, GitHub shows only public apps.
    await callGitHub(`/apps/${slug}`, z.object({ id: z.number() }));
    return null;
  } catch (error) {
    // Anything but "not there", such as too many requests, says nothing about the app.
    return error instanceof GitHubError && error.status === 404
      ? `${env.GITHUB_URL}/settings/apps/${slug}/advanced`
      : null;
  }
}

/** The owner's organizations as of the last sign-in, with the page on GitHub that adds the app to each. */
export async function listOrganizations(db: Db): Promise<Settings['github']['organizations']> {
  const [known] = await db.select().from(owner);
  const url = await getInstallUrl(db);
  return (known?.memberships ?? []).map(({ id, name, admin }) => ({
    name,
    admin,
    connected: known?.organizations.includes(id) ?? false,
    installUrl: `${url}/permissions?suggested_target_id=${id}`,
  }));
}

/** Everything in a list that GitHub gives in pages. */
async function readPages<T>(read: (query: string) => Promise<T[]>): Promise<T[]> {
  const found: T[] = [];
  for (let page = 1; ; page++) {
    const part = await read(`per_page=${PER_PAGE}&page=${page}`);
    found.push(...part);
    if (part.length < PER_PAGE) return found;
  }
}

const installationSchema = z.object({
  id: z.number().int(),
  suspended_at: z.string().nullish(),
  account: z.object({ id: z.number().int(), type: z.string().optional() }).nullable(),
});

/** The organizations that have the app and that the account behind this token can open. */
export async function readOrganizations(token: string): Promise<number[]> {
  const installations = await readPages(
    async (query) =>
      (
        await callGitHub(
          `/user/installations?${query}`,
          z.object({ installations: z.array(installationSchema) }),
          { token },
        )
      ).installations,
  );
  return installations.flatMap(({ account }) => (account?.type === 'Organization' ? [account.id] : []));
}

function appToken(app: App): string {
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  // A minute back for clocks that differ; GitHub allows ten minutes at most.
  const text = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: app.clientId, iat: now - 60, exp: now + 540 })}`;
  return `${text}.${sign('sha256', Buffer.from(text), createPrivateKey(app.privateKey)).toString('base64url')}`;
}

/** A token for one hour: reads one repository's code, or only names and sizes when no repository is given. */
export async function installationToken(db: Db, installationId: number, githubId?: number): Promise<string> {
  const { token } = await callGitHub(
    `/app/installations/${installationId}/access_tokens`,
    z.object({ token: z.string().regex(/^[\w.-]+$/) }),
    {
      method: 'POST',
      token: appToken(await requireApp(db)),
      body:
        githubId === undefined
          ? { permissions: { metadata: 'read' } }
          : { permissions: { contents: 'read' }, repository_ids: [githubId] },
    },
  );
  return token;
}

/**
 * A token to read the code of one repository. If the app was removed and installed again, its installation has a new id,
 * which is looked up and kept.
 */
export async function codeToken(
  db: Db,
  { githubId, installationId }: { githubId: number; installationId: number },
): Promise<string> {
  try {
    return await installationToken(db, installationId, githubId);
  } catch (error) {
    if (!(error instanceof GitHubError) || error.status !== 404) throw error;
    const found = (await listRepositories(db)).find((one) => one.githubId === githubId);
    if (found === undefined || found.installationId === installationId) throw error;
    await db
      .update(repositories)
      .set({ installationId: found.installationId })
      .where(eq(repositories.githubId, githubId));
    return installationToken(db, found.installationId, githubId);
  }
}

/** GitHub allows no other characters, and these are safe in an address and as a command argument. */
const repositorySchema = z.object({
  id: z.number().int(),
  full_name: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  default_branch: z.string(),
  pushed_at: z.string().nullable(),
});
export type GitHubRepository = {
  githubId: number;
  installationId: number;
  name: string;
  defaultBranch: string;
  pushedAt: string | null;
};

function toRepository(
  repository: z.infer<typeof repositorySchema>,
  installationId: number,
): GitHubRepository {
  return {
    githubId: repository.id,
    installationId,
    name: repository.full_name,
    defaultBranch: repository.default_branch,
    pushedAt: repository.pushed_at,
  };
}

/** Every organization of the account behind this token. */
export async function readMemberships(token: string): Promise<Membership[]> {
  const memberships = await readPages((query) =>
    callGitHub(
      `/user/memberships/orgs?state=active&${query}`,
      z.array(
        z.object({ role: z.string(), organization: z.object({ id: z.number().int(), login: z.string() }) }),
      ),
      { token },
    ),
  );
  return memberships
    .map(({ role, organization: { id, login } }) => ({ id, name: login, admin: role === 'admin' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Every repository the app may read, on the owner's account and in the owner's organizations. */
export async function listRepositories(db: Db): Promise<GitHubRepository[]> {
  const [known] = await db.select().from(owner);
  // Anyone on GitHub can install a public app, so other accounts are left out.
  const accounts = new Set(known === undefined ? [] : [known.githubId, ...known.organizations]);
  const token = appToken(await requireApp(db));
  const installations = (
    await readPages((query) =>
      callGitHub(`/app/installations?${query}`, z.array(installationSchema), { token }),
    )
  ).filter((one) => one.suspended_at == null && one.account !== null && accounts.has(one.account.id));
  const found: GitHubRepository[] = [];
  for (const { id } of installations) {
    const token = await installationToken(db, id);
    const part = await readPages(
      async (query) =>
        (
          await callGitHub(
            `/installation/repositories?${query}`,
            z.object({ repositories: z.array(repositorySchema) }),
            { token },
          )
        ).repositories,
    );
    found.push(...part.map((one) => toRepository(one, id)));
  }
  return found;
}

/** The repository as GitHub knows it now. GitHub follows a rename; a new one with the old name is refused. */
export async function readRepository(
  token: string,
  known: { githubId: number; installationId: number; name: string },
): Promise<GitHubRepository> {
  const repository = await callGitHub(`/repos/${known.name}`, repositorySchema, { token });
  if (repository.id !== known.githubId)
    throw new HTTPException(409, { message: `${known.name} is now another repository on GitHub.` });
  return toRepository(repository, known.installationId);
}

export async function readNewestCommit(token: string, name: string): Promise<string> {
  const { sha } = await callGitHub(
    `/repos/${name}/commits/HEAD`,
    z.object({ sha: z.string().regex(/^[0-9a-f]{40,64}$/) }),
    { token },
  );
  return sha;
}

/** Bytes per language. */
export async function readLanguages(token: string, name: string): Promise<Record<string, number>> {
  return callGitHub(`/repos/${name}/languages`, z.record(z.string(), z.number()), { token });
}
