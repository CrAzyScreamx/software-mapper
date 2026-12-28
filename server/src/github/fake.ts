import { execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';
import type { Db } from '../db/client.ts';
import { encrypt } from '../db/encryption.ts';
import { githubApp, owner } from '../db/schema.ts';
import { env } from '../env.ts';

export const OWNER = { id: 7, login: 'ada', type: 'User' };
export const CLONE_TOKEN = 'ghs_onlyForThisTest';
export const WEBHOOK_SECRET = 'webhook-secret';

/** GitHub as far as this app uses it, with one repository, `ada/shop`, that git can really clone. */
export async function startFakeGitHub() {
  const root = mkdtempSync(join(tmpdir(), 'fake-github-'));
  const work = join(root, 'ada', 'shop.git');
  const run = (...args: string[]) =>
    execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
  run('init', '-q', '-b', 'main', work);
  const inWork = (...args: string[]) => run('-C', work, ...args).trim();

  const keys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  });
  const app = {
    id: 99,
    slug: 'software-mapper-test',
    client_id: 'client-1',
    client_secret: 'client-secret',
    webhook_secret: WEBHOOK_SECRET,
    pem: keys.privateKey,
  };
  const fake = {
    /** The account that creates the app, and the one that signs in. */
    creator: OWNER,
    account: OWNER.id,
    /** Tokens asked for, as GitHub got them. */
    tokenRequests: [] as unknown[],
    down: false,
    commit(path: string, text: string): string {
      writeFileSync(join(work, path), text);
      inWork('add', '-A');
      inWork('commit', '-q', '-m', path);
      return inWork('rev-parse', 'HEAD');
    },
  };
  fake.commit('index.ts', 'export const one = 1;\n');

  const repository = () => ({
    id: 1,
    full_name: 'ada/shop',
    default_branch: 'main',
    pushed_at: '2026-01-01T00:00:00Z',
  });

  function answer(path: string, body: string, authorization: string): unknown {
    const bearer = authorization.replace('Bearer ', '');
    if (path === '/app-manifests/good/conversions') return { ...app, owner: fake.creator };
    if (path === '/login/oauth/access_token')
      return body.includes('"code":"good"') && body.includes(app.client_secret)
        ? { access_token: 'user-token' }
        : { error: 'bad_verification_code' };
    if (path === '/user' && bearer === 'user-token') return { id: fake.account, login: 'someone' };
    if (path.startsWith('/app/installations')) {
      const [head = '', payload = '', signature = ''] = bearer.split('.');
      if (
        !verify(
          'sha256',
          Buffer.from(`${head}.${payload}`),
          keys.publicKey,
          Buffer.from(signature, 'base64url'),
        )
      )
        return undefined;
      if (path === '/app/installations') return [{ id: 5, suspended_at: null }];
      fake.tokenRequests.push(JSON.parse(body));
      return { token: CLONE_TOKEN };
    }
    if (bearer !== CLONE_TOKEN) return undefined;
    if (path === '/installation/repositories') return { repositories: [repository()] };
    if (path === '/repos/ada/shop') return repository();
    if (path === '/repos/ada/shop/commits/HEAD') return { sha: inWork('rev-parse', 'HEAD') };
    if (path === '/repos/ada/shop/languages') return { TypeScript: 3500, HTML: 9000 };
    return undefined;
  }

  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://fake');
    if (fake.down) {
      response.writeHead(503).end();
      return;
    }
    if (pathname.startsWith('/ada/shop.git/')) {
      const login = Buffer.from(`x-access-token:${CLONE_TOKEN}`).toString('base64');
      if (request.headers.authorization !== `Basic ${login}`) response.writeHead(403).end();
      else serveGit(root, pathname, searchParams.toString(), request, response);
      return;
    }
    let body = '';
    request.on('data', (part: Buffer) => (body += part.toString()));
    request.on('end', () => {
      const found = answer(pathname, body, request.headers.authorization ?? '');
      response.writeHead(found === undefined ? 404 : 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(found ?? {}));
    });
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  env.GITHUB_URL = url;
  env.GITHUB_API_URL = url;
  afterAll(async () => {
    server.close();
    server.closeAllConnections();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  return fake;
}

/** As if setup was done, with the fake's own keys. */
export async function connectFakeApp(db: Db): Promise<void> {
  const created = (await (await fetch(`${env.GITHUB_API_URL}/app-manifests/good/conversions`)).json()) as {
    pem: string;
  };
  await db.insert(owner).values({ githubId: OWNER.id, login: OWNER.login });
  await db.insert(githubApp).values({
    appId: 99,
    slug: 'software-mapper-test',
    clientId: 'client-1',
    clientSecretEncrypted: encrypt('client-secret', 'clientSecretEncrypted'),
    privateKeyEncrypted: encrypt(created.pem, 'privateKeyEncrypted'),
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
