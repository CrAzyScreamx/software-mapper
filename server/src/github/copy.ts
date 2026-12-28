import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.ts';
import { env } from '../env.ts';
import { codeToken, readRepository, type GitHubRepository } from './app.ts';

const COPIES = resolve(env.DATA_DIR, 'copies');
const TIMEOUT_MS = 15 * 60_000;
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
      ['clone', '--quiet', '--depth=1', '--single-branch', '--no-tags', '--template=', '--', url, dir],
      token,
      signal,
    );
    const commit = await git(['-C', dir, 'rev-parse', 'HEAD'], null, signal).catch(() => {
      throw new HTTPException(409, { message: 'This repository has no code yet.' });
    });
    await rm(join(dir, '.git'), { recursive: true, force: true });
    return await use({ dir, commit: commit.trim(), repository });
  } finally {
    // Windows can hold files for a moment after git ends.
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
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

async function git(args: string[], token: string | null, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const child = spawn('git', args, {
    env: gitEnv(token),
    stdio: ['ignore', 'pipe', 'ignore'],
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    windowsHide: true,
  });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    output += text;
  });
  const code = await new Promise<number | null>((done, reject) => {
    child.on('error', (error) => {
      // An abort is reported before the process has ended; `close` still follows. A missing git has no process.
      if (child.pid === undefined) reject(new Error(`git could not be started: ${error.message}`));
    });
    child.on('close', done);
  });
  signal.throwIfAborted();
  // Git's own message is left out: it can repeat what the server sent.
  if (code !== 0) throw new HTTPException(502, { message: 'The code could not be copied from GitHub.' });
  return output;
}
