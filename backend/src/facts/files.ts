import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { hideSecrets, hideSettings, holdsKey, isSecretStore } from './secrets.ts';

/** Without `code`, the file could not be read. It stays on the map, so the owner can see that it is missing. */
export type SourceText = { path: string; lines: number; hash: string; code: string };
export type Sources = { sources: SourceText[]; leftOut: number };
/** Told before each file, or null for work on all of them. Files in `skip` took too long the last time. */
export type Steps = { skip: ReadonlySet<string>; at: (path: string | null) => void };
export const NO_STEPS: Steps = { skip: new Set(), at: () => undefined };

const MAX_BYTES = 500_000;
/** In bytes. Paths are indexed, and Postgres refuses very long values there. */
const LONGEST_PATH = 1000;
/** Agents read paths outside the code block, where a line break would let a file name speak for the app. */
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;
/** Files opened at once. One by one, a large new copy takes minutes, mostly waiting for the disk. */
const AHEAD = 32;
const CODE = /\.(?:[cm]?[jt]s|[jt]sx|py)$/;
/** How the code is built, started and checked. Has no functions or connections, and is found by its text. */
const SETTINGS =
  /(?:\.(?:ya?ml|toml|conf|ini|cfg|sh|ps1)|(?:^|\/)(?:(?:Docker|Container|Caddy|Make|Proc)file|(?:Docker|Container)file\.[\w.-]+|[\w.-]+\.Dockerfile))$/;
const LOCK_FILE = /(?:^|[/.-])lock\.(?:ya?ml|toml)$/;
/** Larger ones hold data, such as translations. */
const MAX_SETTINGS = 50_000;
/** Folders with a dot in front are for tools, except these. */
const CHECKS_FOLDERS = new Set(['.github', '.circleci']);
const SKIPPED_FOLDERS = new Set(
  'node_modules bower_components vendor third_party dist venv site-packages __pycache__ __snapshots__ __generated__ generated'.split(
    ' ',
  ),
);
const GENERATED_NAME =
  /(?:\.d\.[cm]?ts|[.-]min\.[cm]?js|\.bundle\.js|\.(?:gen|generated)\.\w+|_pb2(?:_grpc)?\.py|_pb\.[jt]s)$/;
const GENERATED_TEXT =
  /@generated\b|\bDO NOT EDIT\b|\b(?:auto-?|automatically )generated (?:by|file|from|code)/i;
/** Whole data files whose only job is to hold secrets. They are never opened. */
const SECRET_NAME =
  /^(?:\.env.*|\.netrc|\.npmrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519).*|.*\.(?:pem|key|p12|pfx|jks|keystore)|(?:.*[._-])?(?:secrets?|credentials?)\.(?:json|ya?ml|toml|ini|env|txt))$/i;

export const isCode = (path: string): boolean => CODE.test(path);
const isSettings = (path: string): boolean => SETTINGS.test(path) && !LOCK_FILE.test(path);

const isSecretFile = (name: string): boolean => SECRET_NAME.test(name);

/**
 * Every file path below `dir`, sorted, without skipped folders. Links are left out:
 * a repository could point one at a file on this server. So are names that hold a key or control characters.
 */
export async function listPaths(dir: string, { at }: Steps = NO_STEPS): Promise<string[]> {
  // A set, because names that aren't UTF-8 can become the same text.
  const found = new Set<string>();
  const walk = async (folder: string): Promise<void> => {
    at(null);
    const entries = await readdir(join(dir, folder), { withFileTypes: true }).catch((error: unknown) => {
      if (folder === '') throw error;
      return [];
    });
    for (const entry of entries) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (Buffer.byteLength(path) > LONGEST_PATH || CONTROL.test(entry.name) || holdsKey(entry.name))
        continue;
      if (entry.isDirectory()) {
        if (
          !SKIPPED_FOLDERS.has(entry.name) &&
          (!entry.name.startsWith('.') || CHECKS_FOLDERS.has(entry.name))
        )
          await walk(path);
      } else if (entry.isFile() && !isSecretFile(entry.name)) found.add(path);
    }
  };
  await walk('');
  return [...found].sort();
}

/** Null for a file that is too large. */
async function readRaw(dir: string, path: string): Promise<string | null> {
  const full = join(dir, path);
  return (await stat(full)).size > MAX_BYTES ? null : readFile(full, 'utf8');
}

const clean = (raw: string | null, hide = hideSecrets): string | null =>
  raw === null || raw.includes('\0') ? null : hide(raw.replaceAll('\r\n', '\n'));

/** Reads one file with its secrets hidden. File text enters the app only here and in `readSources`. */
export const readClean = async (dir: string, path: string): Promise<string | null> =>
  clean(await readRaw(dir, path));

const isMinified = (text: string): boolean =>
  text.length > 5000 && text.length / text.split('\n').length > 300;

export const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The code and settings files a map is made from, and how much code was left out: generated, too large or not text. */
export async function readSources(
  dir: string,
  paths: string[],
  { skip, at }: Steps = NO_STEPS,
): Promise<Sources> {
  const sources: SourceText[] = [];
  const all = paths.filter((path) => isCode(path) || isSettings(path));
  const wanted = all.filter((path) => !GENERATED_NAME.test(path));
  let leftOut = all.length - wanted.length;
  const opened: Promise<string | null | undefined>[] = [];
  for (const [i, path] of wanted.entries()) {
    for (const next of wanted.slice(i + opened.length, i + AHEAD))
      opened.push(skip.has(next) ? Promise.resolve(undefined) : readRaw(dir, next).catch(() => undefined));
    at(path);
    // One file that can't be opened, such as a name that isn't UTF-8, must not end the build.
    const raw = await opened.shift();
    if (raw === undefined) {
      sources.push({ path, code: '', lines: 0, hash: hashOf(`not read: ${path}`) });
      continue;
    }
    const settings = !isCode(path);
    if (settings && raw !== null && (raw.length > MAX_SETTINGS || isSecretStore(raw))) continue;
    const code = clean(raw, settings ? hideSettings : hideSecrets);
    if (code === null || GENERATED_TEXT.test(code.slice(0, 600)) || isMinified(code)) {
      leftOut++;
      continue;
    }
    if (!code.trim()) continue;
    sources.push({
      path,
      code,
      lines: code.replace(/\n$/, '').split('\n').length,
      hash: hashOf(code),
    });
  }
  // Without this, a copy deleted while it is read would look like a repository whose files can't be opened.
  at(null);
  await stat(dir);
  return { sources, leftOut };
}

/** Lines in each top folder, biggest first. Files at the top are counted under ".". */
export function linesPerFolder(files: { path: string; lines: number }[]): { path: string; lines: number }[] {
  const totals = new Map<string, number>();
  for (const { path, lines } of files) {
    const folder = path.includes('/') ? path.slice(0, path.indexOf('/')) : '.';
    totals.set(folder, (totals.get(folder) ?? 0) + lines);
  }
  return [...totals].map(([path, lines]) => ({ path, lines })).sort((a, b) => b.lines - a.lines);
}
