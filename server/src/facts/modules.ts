import { posix } from 'node:path';
import { NO_STEPS } from './files.ts';
import type { Steps } from './files.ts';

/** Reads a small settings file such as package.json, or null. Only called with paths from the file list. */
export type ReadText = (path: string) => Promise<string | null>;
/** A found file, a package outside the repository, or neither. */
export type Target = { file: string } | { outside: string } | null;
export type ModuleFinder = (from: string, module: string) => Target;

const ENDINGS = [
  '',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
  '/index.mjs',
];
const PACKAGE_NAME = /^(?:@[\w.-]+\/)?[\w.-]+/;

type Alias = { folder: string; start: string; end: string; targets: string[] };
type Workspace = { name: string; folder: string; exports: Record<string, string[]>; entries: string[] };
type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(strings)
      : isObject(value)
        ? Object.values(value).flatMap(strings)
        : [];

/** JSON that may hold comments and trailing commas, as tsconfig.json does. */
export function parseLooseJson(text: string): Json {
  const plain = text
    // The ends are optional: looking for a missing one again from every quote takes minutes on a long file.
    .replace(/("(?:\\.|[^"\\])*"?)|\/\/.*|\/\*[\s\S]*?(?:\*\/|$)/g, (_, quoted?: string) => quoted ?? '')
    .replace(/("(?:\\.|[^"\\])*"?)|,(?=\s*[}\]])/g, (_, quoted?: string) => quoted ?? '');
  try {
    const value: unknown = JSON.parse(plain);
    return isObject(value) ? value : {};
  } catch {
    return {};
  }
}

const inside = (folder: string, path: string): string =>
  posix.join(folder || '.', path).replace(/^\.\/|^\.$/, '');
const folderOf = (path: string): string => inside(posix.dirname(path), '.').replace(/\/$/, '');

function ancestors(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return Array.from({ length: parts.length + 1 }, (_, i) => parts.slice(0, parts.length - i).join('/'));
}

export async function scriptModules(
  paths: string[],
  read: ReadText,
  { skip, at }: Steps = NO_STEPS,
): Promise<ModuleFinder> {
  const all = new Set(paths);
  const aliases: Alias[] = [];
  const workspaces: Workspace[] = [];

  const near = (path: string): string | null => {
    const clean = inside('', path).replace(/\/$/, '');
    if (clean.startsWith('..')) return null;
    // Settings files such as package.json are in the list too, and they are not on the map.
    const isCode = (p: string): boolean => all.has(p) && /\.[cm]?[jt]sx?$/.test(p);
    const direct = ENDINGS.map((ending) => (clean ? clean + ending : ending.slice(1))).find(isCode);
    if (direct) return direct;
    // TypeScript files are imported by the name of the JavaScript they become.
    const typescript = clean.replace(/\.([cm]?)js(x?)$/, '.$1ts$2');
    return [typescript, `${typescript}x`].find(isCode) ?? null;
  };

  async function readAliases(path: string, folder: string, seen: Set<string>): Promise<void> {
    if (seen.has(path) || !all.has(path)) return;
    seen.add(path);
    const config = parseLooseJson((await read(path)) ?? '');
    const options = isObject(config.compilerOptions) ? config.compilerOptions : {};
    const base = inside(folderOf(path), typeof options.baseUrl === 'string' ? options.baseUrl : '.');
    if (isObject(options.paths)) {
      for (const [pattern, targets] of Object.entries(options.paths)) {
        const [start = '', end] = pattern.split('*');
        aliases.push({
          folder,
          start,
          end: end ?? '\0',
          targets: strings(targets).map((target) => inside(base, target)),
        });
      }
    }
    if (typeof options.baseUrl === 'string')
      aliases.push({ folder, start: '', end: '', targets: [inside(base, '*')] });
    for (const parent of strings(config.extends)) {
      if (parent.startsWith('.'))
        await readAliases(
          inside(folderOf(path), parent.endsWith('.json') ? parent : `${parent}.json`),
          folder,
          seen,
        );
    }
  }

  async function readSettings(path: string): Promise<void> {
    const name = posix.basename(path);
    if (/^[jt]sconfig.*\.json$/.test(name)) await readAliases(path, folderOf(path), new Set());
    if (name !== 'package.json') return;
    const manifest = parseLooseJson((await read(path)) ?? '');
    const folder = folderOf(path);
    const map = (value: unknown): Record<string, string[]> => {
      if (!isObject(value) || !Object.keys(value).some((key) => /^[.#]/.test(key)))
        return { '.': strings(value) };
      return Object.fromEntries(Object.entries(value).map(([key, targets]) => [key, strings(targets)]));
    };
    for (const [pattern, targets] of Object.entries(map(manifest.imports))) {
      if (!pattern.startsWith('#')) continue;
      const [start = '', end] = pattern.split('*');
      aliases.push({
        folder,
        start,
        end: end ?? '\0',
        targets: targets.map((target) => inside(folder, target)),
      });
    }
    if (typeof manifest.name === 'string') {
      const entries = strings([manifest.source, manifest.types, manifest.module, manifest.main]);
      workspaces.push({ name: manifest.name, folder, exports: map(manifest.exports), entries });
    }
  }
  for (const path of paths) {
    if (skip.has(path)) continue;
    at(path);
    // A strange settings file, such as one nested thousands of levels deep, only loses its own short names.
    await readSettings(path).catch(() => undefined);
  }

  const viaAlias = (from: string, module: string): string | null => {
    for (const folder of ancestors(from)) {
      const fitting = aliases.filter(
        (a) =>
          a.folder === folder &&
          (a.end === '\0' ? module === a.start : module.startsWith(a.start) && module.endsWith(a.end)),
      );
      for (const alias of fitting.sort((a, b) => b.start.length - a.start.length)) {
        const middle =
          alias.end === '\0' ? '' : module.slice(alias.start.length, module.length - alias.end.length);
        for (const target of alias.targets) {
          const hit = near(target.replace('*', middle));
          if (hit) return hit;
        }
      }
    }
    return null;
  };

  const viaWorkspace = (module: string): { known: boolean; file: string | null } => {
    const workspace = workspaces.find((w) => module === w.name || module.startsWith(`${w.name}/`));
    if (!workspace) return { known: false, file: null };
    const rest = module.slice(workspace.name.length + 1);
    const wanted = rest ? `./${rest}` : '.';
    const candidates = Object.entries(workspace.exports).flatMap(([pattern, targets]) => {
      const [start = '', end] = pattern.split('*');
      if (end === undefined) return pattern === wanted ? targets : [];
      return wanted.startsWith(start) && wanted.endsWith(end)
        ? targets.map((t) => t.replace('*', wanted.slice(start.length, wanted.length - end.length)))
        : [];
    });
    if (!rest) candidates.push(...workspace.entries);
    // Packages point at their built files, which aren't in the repository. The source usually has the same name.
    const sources = candidates.flatMap((c) => [
      c,
      ...['src', ''].map((s) =>
        c.replace(/^(?:\.\/)?(?:dist|build|lib|out)\//, s && `${s}/`).replace(/\.d\.([cm]?)ts$/, '.$1js'),
      ),
    ]);
    for (const candidate of [...sources, rest || 'index', `src/${rest || 'index'}`]) {
      const hit = near(inside(workspace.folder, candidate));
      if (hit) return { known: true, file: hit };
    }
    return { known: true, file: null };
  };

  return (from, module) => {
    const clean = module.replace(/[?#].*$/, (rest, at: number) => (at === 0 ? rest : ''));
    if (clean.startsWith('.')) {
      const file = near(inside(posix.dirname(from), clean));
      return file ? { file } : null;
    }
    const file = viaAlias(from, clean);
    if (file) return { file };
    const workspace = viaWorkspace(clean);
    if (workspace.known) return workspace.file ? { file: workspace.file } : null;
    if (/^(?:node:|bun:|https?:|virtual:|[@~]\/|[/~#])/.test(clean)) return null;
    const name = PACKAGE_NAME.exec(clean.replace(/^(?:npm|jsr):/, ''))?.[0];
    return name ? { outside: name } : null;
  };
}

/** Finds Python modules by dotted name; a leading dot means relative to the importing file. */
export function pythonModules(paths: string[]): ModuleFinder {
  const all = new Set(paths);
  const folders = new Set(paths.filter((p) => p.endsWith('.py')).flatMap(ancestors));
  const packages = new Set(paths.filter((p) => posix.basename(p) === '__init__.py').map(folderOf));
  const roots = new Set(['', 'src']);
  for (const path of paths) {
    const name = posix.basename(path);
    if (['pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'manage.py'].includes(name))
      roots.add(folderOf(path)).add(inside(folderOf(path), 'src'));
  }
  for (const folder of packages) if (!packages.has(folderOf(folder))) roots.add(folderOf(folder));

  const at = (folder: string, dotted: string): string | null => {
    const base = inside(folder, dotted.replaceAll('.', '/'));
    if (base && all.has(`${base}.py`)) return `${base}.py`;
    const init = base ? `${base}/__init__.py` : '__init__.py';
    return all.has(init) ? init : null;
  };

  return (from, module) => {
    const dots = /^\.*/.exec(module)?.[0].length ?? 0;
    if (dots) {
      const folder = ancestors(from)[dots - 1];
      const file = folder === undefined ? null : at(folder, module.slice(dots));
      return file ? { file } : null;
    }
    const near = ancestors(from);
    // The nearest root wins, so two apps in one repository can both have a "models" module.
    for (const root of [
      ...new Set([near[0] ?? '', ...near.filter((folder) => roots.has(folder)), ...roots]),
    ]) {
      const file = at(root, module);
      if (file && file !== from) return { file };
    }
    const top = module.split('.')[0] ?? '';
    const known = [...roots].some((root) => folders.has(inside(root, top)));
    return known || !top ? null : { outside: top };
  };
}
