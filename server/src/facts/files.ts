import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { hideSecrets, holdsKey } from './secrets.ts';

/** Without `code`, the file could not be read. It stays on the map, so the owner can see that it is missing. */
export type SourceText = { path: string; lines: number; hash: string; code: string };
/** Told before each file, or null for work on all of them. Files in `skip` took too long the last time. */
export type Steps = { skip: ReadonlySet<string>; at: (path: string | null) => void };
export const NO_STEPS: Steps = { skip: new Set(), at: () => undefined };

const MAX_BYTES = 500_000;
/** Paths are indexed, and Postgres refuses very long values there. */
const LONGEST_PATH = 1000;
const CODE = /\.(?:[cm]?[jt]s|[jt]sx|py)$/;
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

export const isSecretFile = (name: string): boolean => SECRET_NAME.test(name);

/**
 * Every file path below `dir`, sorted, without skipped folders. Links are left out:
 * a repository could point one at a file on this server. So are names that hold a key.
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
      if (path.length > LONGEST_PATH || holdsKey(entry.name)) continue;
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name) && !entry.name.startsWith('.')) await walk(path);
      } else if (entry.isFile() && !isSecretFile(entry.name)) found.add(path);
    }
  };
  await walk('');
  return [...found].sort();
}

/** Reads one file with its secrets hidden. The only way file text enters the app. */
export async function readClean(dir: string, path: string): Promise<string | null> {
  const full = join(dir, path);
  if ((await stat(full)).size > MAX_BYTES) return null;
  const raw = await readFile(full, 'utf8');
  if (raw.includes('\0')) return null;
  return hideSecrets(raw.replaceAll('\r\n', '\n'));
}

const isMinified = (text: string): boolean =>
  text.length > 5000 && text.length / text.split('\n').length > 300;

const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The code files a map is made from. */
export async function readSources(
  dir: string,
  paths: string[],
  { skip, at }: Steps = NO_STEPS,
): Promise<SourceText[]> {
  const sources: SourceText[] = [];
  for (const path of paths) {
    if (!CODE.test(path) || GENERATED_NAME.test(path)) continue;
    at(path);
    // One file that can't be opened, such as a name that isn't UTF-8, must not end the build.
    const code = skip.has(path) ? undefined : await readClean(dir, path).catch(() => undefined);
    if (code === undefined) {
      sources.push({ path, code: '', lines: 0, hash: hashOf(`not read: ${path}`) });
      continue;
    }
    if (!code?.trim() || GENERATED_TEXT.test(code.slice(0, 600)) || isMinified(code)) continue;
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
  return sources;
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
