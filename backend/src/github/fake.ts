import { execFileSync, spawn } from 'node:child_process';
import { createHmac, generateKeyPairSync, verify } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import type { Db } from '../db/client.ts';
import { encrypt } from '../db/encryption.ts';
import { githubApp, owner } from '../db/schema.ts';
import { env } from '../env.ts';

export const OWNER = { id: 7, login: 'ada', type: 'User' };
const STRANGER = { id: 8, login: 'mallory' };
export const CLONE_TOKEN = 'ghs_onlyForThisTest';
export const WEBHOOK_SECRET = 'webhook-secret';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});
const APP = {
  id: 99,
  slug: 'software-mapper-test',
  client_id: 'client-1',
  client_secret: 'client-secret',
  webhook_secret: WEBHOOK_SECRET,
  pem: privateKey,
};
const LANGUAGES: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.js': 'JavaScript',
  '.py': 'Python',
};

export type Push = { body: string; headers: Record<string, string> };
export type FakeGitHub = Awaited<ReturnType<typeof createFakeGitHub>>;
type Page = (
  path: string,
  query: URLSearchParams,
  body: string,
) => string | Promise<string | undefined> | undefined;

/**
 * GitHub as far as this app uses it, with repositories that git can really clone. It points the app at itself.
 * `folders`: the starting files of each repository. `page` answers what a browser asks for.
 */
export async function createFakeGitHub(
  folders: Record<string, string>,
  port = 0,
  page: Page = () => undefined,
) {
  const root = mkdtempSync(join(tmpdir(), 'fake-github-'));
  const names = Object.keys(folders);
  const workOf = (name: string) => join(root, `${name}.git`);
  const gitWith = (input: string, name: string, ...args: string[]) =>
    execFileSync('git', ['-C', workOf(name), '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
      input,
    }).trim();
  const git = (name: string, ...args: string[]) => gitWith('', name, ...args);
  const save = (name: string, message: string): string => {
    git(name, 'add', '-A');
    git(name, 'commit', '-q', '-m', message);
    return git(name, 'rev-parse', 'HEAD');
  };
  for (const [name, folder] of Object.entries(folders)) {
    mkdirSync(workOf(name), { recursive: true });
    git(name, 'init', '-q', '-b', 'main');
    cpSync(folder, workOf(name), { recursive: true });
    save(name, 'Start');
  }

  const fake = {
    url: '',
    names,
    /** The account that creates the app, and the one that signs in with the code "good". */
    creator: OWNER,
    account: OWNER.id,
    /** False until the owner chose repositories for the new app. */
    installed: true,
    /** Its number. Another one stands for an app that was removed and installed again. */
    installation: 5,
    /** False for an app from before organizations were supported. */
    public: true,
    /** Organizations of the owner, with the app or without. */
    memberships: [] as { role: string; organization: { id: number; login: string } }[],
    /** Other accounts that installed the app, each with one repository. `open`: the owner can open that account. */
    elsewhere: [] as { installation: number; id: number; type: string; repository: string; open: boolean }[],
    /** Repositories whose details GitHub refuses. */
    blocked: [] as string[],
    /** Tokens asked for, as GitHub got them. */
    tokenRequests: [] as unknown[],
    down: false,
    read: (path: string, name = 'ada/shop'): string => readFileSync(join(workOf(name), path), 'utf8'),
    commit(path: string, text: string, name = 'ada/shop'): string {
      const file = join(workOf(name), path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      return save(name, path);
    },
    /** Puts `file` on the main branch ten times in each of ten folders, `levels` deep. Without a file, only folders. */
    commitTree(levels: number, file: string | null, name = 'ada/shop'): void {
      const ten = (line: string) =>
        gitWith(
          Array(10)
            .fill(line)
            .map((one, i) => `${one}\tn${i}\n`)
            .join(''),
          name,
          'mktree',
        );
      let tree = gitWith('', name, 'mktree');
      if (file !== null) tree = ten(`100644 blob ${gitWith(file, name, 'hash-object', '-w', '--stdin')}`);
      for (let level = 0; level < levels; level++) tree = ten(`040000 tree ${tree}`);
      git(name, 'update-ref', 'refs/heads/main', git(name, 'commit-tree', '-m', 'Tree', tree));
    },
    /** What GitHub sends to the webhook for the newest commit. */
    pushOf(name = 'ada/shop'): Push {
      const body = JSON.stringify({
        ref: 'refs/heads/main',
        after: git(name, 'rev-parse', 'HEAD'),
        deleted: false,
        repository: { id: names.indexOf(name) + 1, default_branch: 'main' },
      });
      return { body, headers: { 'x-github-event': 'push', 'x-hub-signature-256': signPush(body) } };
    },
    close: async () => {
      server.close();
      server.closeAllConnections();
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };

  const describe = (name: string) => ({
    id: names.indexOf(name) + 1,
    full_name: name,
    default_branch: 'main',
    pushed_at: git(name, 'log', '-1', '--format=%cI'),
  });

  function languagesOf(name: string): Record<string, number> {
    const sizes: Record<string, number> = {};
    for (const entry of readdirSync(workOf(name), { recursive: true, withFileTypes: true })) {
      const language = LANGUAGES[extname(entry.name)];
      if (!entry.isFile() || language === undefined) continue;
      const size = readFileSync(join(entry.parentPath, entry.name)).length;
      sizes[language] = (sizes[language] ?? 0) + size;
    }
    return sizes;
  }

  function answer(path: string, body: string, authorization: string): unknown {
    const bearer = authorization.replace('Bearer ', '');
    if (path === '/app-manifests/good/conversions') return { ...APP, owner: fake.creator };
    if (path === '/login/oauth/access_token') {
      const { code, client_secret: secret } = JSON.parse(body) as Record<string, string>;
      return secret === APP.client_secret && (code === 'good' || code === 'stranger')
        ? { access_token: `${code}-user-token` }
        : { error: 'bad_verification_code' };
    }
    if (path === '/user' && bearer === 'good-user-token') return { id: fake.account };
    if (path === '/user' && bearer === 'stranger-user-token') return STRANGER;
    if (path === `/apps/${APP.slug}`) return fake.public ? { id: APP.id } : undefined;
    if (path === '/user/memberships/orgs' && bearer.endsWith('-user-token')) return fake.memberships;
    const own = fake.installed
      ? [{ id: fake.installation, suspended_at: null, account: { id: OWNER.id, type: OWNER.type } }]
      : [];
    const others = (list: typeof fake.elsewhere) =>
      list.map(({ installation, id, type }) => ({
        id: installation,
        suspended_at: null,
        account: { id, type },
      }));
    if (path === '/user/installations' && bearer.endsWith('-user-token'))
      return { installations: [...own, ...others(fake.elsewhere.filter((one) => one.open))] };
    const other = fake.elsewhere.find(
      (one) =>
        path === `/app/installations/${one.installation}/access_tokens` ||
        bearer === `ghs_other${one.installation}`,
    );
    if (path.startsWith('/app/installations')) {
      if (!isAppToken(bearer)) return undefined;
      if (path === '/app/installations') return [...own, ...others(fake.elsewhere)];
      if (other !== undefined) return { token: `ghs_other${other.installation}` };
      if (path !== `/app/installations/${fake.installation}/access_tokens`) return undefined;
      fake.tokenRequests.push(JSON.parse(body));
      return { token: CLONE_TOKEN };
    }
    if (other !== undefined && path === '/installation/repositories')
      return {
        repositories: [
          { id: 1000 + other.id, full_name: other.repository, default_branch: 'main', pushed_at: null },
        ],
      };
    if (bearer !== CLONE_TOKEN) return undefined;
    if (path === '/installation/repositories') {
      const unknown = fake.blocked.filter((name) => !names.includes(name));
      const listed = unknown.map((name, at) => ({
        id: 100 + at,
        full_name: name,
        default_branch: 'main',
        pushed_at: '2026-01-01T00:00:00Z',
      }));
      return { repositories: [...names.map(describe), ...listed] };
    }
    const name = names.find((one) => path === `/repos/${one}` || path.startsWith(`/repos/${one}/`));
    if (name === undefined) return undefined;
    const rest = path.slice(`/repos/${name}`.length);
    if (fake.blocked.includes(name)) return undefined;
    if (rest === '') return describe(name);
    if (rest === '/commits/HEAD') return { sha: git(name, 'rev-parse', 'HEAD') };
    if (rest === '/languages') return languagesOf(name);
    return undefined;
  }

  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://fake');
    if (fake.down) {
      response.writeHead(503).end();
      return;
    }
    if (names.some((name) => pathname.startsWith(`/${name}.git/`))) {
      const login = Buffer.from(`x-access-token:${CLONE_TOKEN}`).toString('base64');
      if (request.headers.authorization !== `Basic ${login}`) response.writeHead(403).end();
      else serveGit(root, pathname, searchParams.toString(), request, response);
      return;
    }
    const reply = async (body: string) => {
      const html = await page(pathname, searchParams, body);
      if (html !== undefined) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
        return;
      }
      const found = answer(pathname, body, request.headers.authorization ?? '');
      response.writeHead(found === undefined ? 404 : 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(found ?? {}));
    };
    let body = '';
    request.on('data', (part: Buffer) => (body += part.toString()));
    request.on('end', () => {
      reply(body).catch((error: unknown) => {
        response.writeHead(500).end(String(error));
      });
    });
  });
  await new Promise<void>((ready, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', ready);
  });
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  env.GITHUB_URL = fake.url;
  env.GITHUB_API_URL = fake.url;
  return fake;
}

const signPush = (body: string): string =>
  `sha256=${createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex')}`;

function isAppToken(token: string): boolean {
  const [head = '', payload = '', signature = ''] = token.split('.');
  return verify('sha256', Buffer.from(`${head}.${payload}`), publicKey, Buffer.from(signature, 'base64url'));
}

/** As if setup was done, with the fake's own keys. */
export async function connectFakeApp(db: Db): Promise<void> {
  await db.insert(owner).values({ githubId: OWNER.id, login: OWNER.login });
  await db.insert(githubApp).values({
    appId: APP.id,
    slug: APP.slug,
    clientId: APP.client_id,
    clientSecretEncrypted: encrypt(APP.client_secret, 'clientSecretEncrypted'),
    privateKeyEncrypted: encrypt(APP.pem, 'privateKeyEncrypted'),
    webhookSecretEncrypted: encrypt(WEBHOOK_SECRET, 'webhookSecretEncrypted'),
  });
}

/** Git's own server program, called the way a web server calls it (CGI). */
function serveGit(
  root: string,
  path: string,
  query: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  const child = spawn('git', ['http-backend'], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: '1',
      PATH_INFO: path,
      QUERY_STRING: query,
      REQUEST_METHOD: request.method,
      CONTENT_TYPE: request.headers['content-type'] ?? '',
      HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '',
      GIT_PROTOCOL: String(request.headers['git-protocol'] ?? ''),
    },
  });
  request.pipe(child.stdin);
  const parts: Buffer[] = [];
  child.stdout.on('data', (part: Buffer) => parts.push(part));
  child.on('close', () => {
    const output = Buffer.concat(parts);
    const split = output.indexOf('\r\n\r\n');
    const headers = output.subarray(0, split).toString().split('\r\n');
    for (const line of headers) {
      const [name = '', value = ''] = line.split(': ');
      if (name === 'Status') response.statusCode = Number.parseInt(value);
      else response.setHeader(name, value);
    }
    response.end(output.subarray(split + 4));
  });
}
