import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { env } from '../env.ts';
import { codeToken, readRepository, type GitHubRepository } from './app.ts';

const COPIES = resolve(env.DATA_DIR, 'copies');
const TIMEOUT_MS = 15 * 60_000;
/** Git stores equal files and folders once, so a tiny push can unpack to any size. */
const MAX_BYTES = 2 * 1024 ** 3;
const MAX_ENTRIES = 200_000;
/** What git itself needs. Nothing else from our environment reaches it. */
const PASSED_ON = [
  'PATH',
  'SystemRoot',
  'TEMP',
  'TMP',
  'HTTPS_PROXY',
  'https_proxy',
  'NO_PROXY',
  'no_proxy',
  'SSL_CERT_FILE',
];

export type Copy = { dir: string; commit: string; repository: GitHubRepository };

/**
 * Gets the newest code of the default branch in a temporary folder, and removes the folder once `use` is done.
 * `dir` holds the files only, without git's own folder.
 */
export async function copyRepository<Result>(
  db: Db,
  known: { githubId: number; installationId: number; name: string },
  signal: AbortSignal,
  use: (copy: Copy) => Promise<Result>,
): Promise<Result> {
  const token = await codeToken(db, known);
  const repository = await readRepository(token, known);
  await mkdir(COPIES, { recursive: true });
  const dir = await mkdtemp(join(COPIES, 'copy-'));
  try {
    const url = `${env.GITHUB_URL}/${repository.name}.git`;
    await git(
      [
        'clone',
        '--quiet',
        '--depth=1',
        '--single-branch',
        '--no-tags',
        '--no-checkout',
        '--template=',
        '--',
        url,
        dir,
      ],
      token,
      signal,
    );
    const commit = await git(['-C', dir, 'rev-parse', 'HEAD'], null, signal).catch(() => {
      throw new HTTPException(409, { message: 'This repository has no code yet.' });
    });
    await checkSize(dir, signal);
    // These win over the repository's own .gitattributes, which could make files larger than what was counted.
    await mkdir(join(dir, '.git', 'info'), { recursive: true });
    await writeFile(
      join(dir, '.git', 'info', 'attributes'),
      '* -text -eol -ident -filter -working-tree-encoding\n',
    );
    await git(['-C', dir, 'checkout', '--quiet', '--force', 'HEAD'], null, signal);
    await remove(join(dir, '.git'));
    return await use({ dir, commit: commit.trim(), repository });
  } finally {
    await remove(dir);
  }
}

/** Windows can hold files for a moment after git ends. */
const remove = (path: string): Promise<void> =>
  rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

/** Counts while git is still listing, because the list itself can be endless. Folders count too. */
async function checkSize(dir: string, signal: AbortSignal): Promise<void> {
  let bytes = 0;
  let entries = 0;
  let rest = '';
  await git(['-C', dir, 'ls-tree', '-r', '-t', '--format=%(objectsize)', 'HEAD'], null, signal, (text) => {
    const lines = (rest + text).split('\n');
    rest = lines.pop() ?? '';
    entries += lines.length;
    // Folders have "-" for a size.
    for (const line of lines) bytes += Number.parseInt(line, 10) || 0;
    if (bytes > MAX_BYTES || entries > MAX_ENTRIES)
      throw new HTTPException(409, {
        message: 'This repository is too large to map: more than 2 GB, or 200,000 files and folders.',
      });
  });
}

/** Copies left behind by a crash. Call it at start, before any copy is made. */
export async function removeOldCopies(): Promise<void> {
  await rm(COPIES, { recursive: true, force: true });
}

/**
 * Settings travel in environment variables: unlike arguments, other users of the computer can't read them,
 * and unlike a config file or an address with the token in it, git doesn't write them down.
 */
function gitEnv(token: string | null): Record<string, string> {
  const config: [string, string][] = [
    ['credential.helper', ''],
    // Repository content is untrusted: a link could point at files outside the copy.
    ['core.symlinks', 'false'],
    ['core.hooksPath', '/dev/null'],
    ['core.longpaths', 'true'],
    // A redirect could take the token to another server.
    ['http.followRedirects', 'false'],
  ];
  if (token !== null) {
    const login = Buffer.from(`x-access-token:${token}`).toString('base64');
    config.push([`http.${env.GITHUB_URL}/.extraHeader`, `Authorization: Basic ${login}`]);
  }
  const passed = PASSED_ON.flatMap((name) => {
    const value = process.env[name];
    return value === undefined ? [] : [[name, value] as const];
  });
  return {
    ...Object.fromEntries(passed),
    HOME: COPIES,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ALLOW_PROTOCOL: new URL(env.GITHUB_URL).protocol.slice(0, -1),
    GIT_CONFIG_COUNT: String(config.length),
    ...Object.fromEntries(
      config.flatMap(([key, value], i) => [
        [`GIT_CONFIG_KEY_${i}`, key],
        [`GIT_CONFIG_VALUE_${i}`, value],
      ]),
    ),
  };
}

/** With `read`, the output goes there piece by piece. An error thrown by it ends git, and is passed on. */
async function git(
  args: string[],
  token: string | null,
  signal: AbortSignal,
  read?: (text: string) => void,
): Promise<string> {
  signal.throwIfAborted();
  const refused = new AbortController();
  const child = spawn('git', args, {
    env: gitEnv(token),
    stdio: ['ignore', 'pipe', 'ignore'],
    signal: AbortSignal.any([signal, refused.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    windowsHide: true,
  });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    if (read === undefined) output += text;
    else if (!refused.signal.aborted)
      try {
        read(text);
      } catch (error) {
        refused.abort(error);
      }
  });
  const code = await new Promise<number | null>((done, reject) => {
    child.on('error', (error) => {
      // An abort is reported before the process has ended; `close` still follows. A missing git has no process.
      if (child.pid === undefined) reject(new Error(`git could not be started: ${error.message}`));
    });
    child.on('close', done);
  });
  signal.throwIfAborted();
  refused.signal.throwIfAborted();
  // Git's own message is left out: it can repeat what the server sent.
  if (code !== 0) throw new HTTPException(502, { message: 'The code could not be copied from GitHub.' });
  return output;
}
