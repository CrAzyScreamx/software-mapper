import { builtinModules } from 'node:module';
import { listPaths, NO_STEPS, readClean, readSources } from './files.ts';
import type { SourceText, Steps } from './files.ts';
import { pythonModules, scriptModules } from './modules.ts';
import type { ModuleFinder } from './modules.ts';
import { parseFile } from './parser.ts';
import type { CallFact, ParsedFile, SymbolFact } from './parser.ts';

export type FileFacts = SourceText & { misread: boolean; symbols: SymbolFact[]; outside: string[] };
/** `fromSymbol` and `toSymbol` are positions in the symbols of their files. */
export type ConnectionFact = {
  from: string;
  to: string;
  fromSymbol: number | null;
  toSymbol: number | null;
  kind: 'import' | 'call';
  certainty: 'certain' | 'likely';
  weight: number;
};
export type Facts = {
  files: FileFacts[];
  connections: ConnectionFact[];
  misread: number;
  unresolved: number;
  leftOut: number;
};

const PYTHON_BUILTIN = new Set(
  `__future__ abc argparse array ast asyncio atexit base64 binascii bisect builtins bz2 calendar cmath cmd code codecs collections colorsys compileall concurrent configparser contextlib contextvars copy copyreg cProfile csv ctypes curses dataclasses datetime dbm decimal difflib dis doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap modulefinder multiprocessing netrc numbers operator optparse os pathlib pdb pickle pickletools pkgutil platform plistlib poplib posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tarfile tempfile termios textwrap threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo`.split(
    ' ',
  ),
);
const NODE_BUILTIN = new Set(builtinModules);
const SERVICE = /["'`]https?:\/\/((?:[\w-]+\.)+[a-z]{2,})(?=[/:"'`?#])/gi;
const NOT_A_SERVICE =
  /(?:^|\.)(?:example\.(?:com|org|net)|w3\.org|schema\.org|json-schema\.org|localhost|test|local|invalid|example)$/i;

/** Names of packages are indexed, and Postgres refuses very long values there. */
const LONGEST_NAME = 200;

type Place = { file: string; symbol: number | null };
type Binding = { local: string; name: string; file: string };
type Linked = {
  source: SourceText;
  parsed: ParsedFile;
  byName: Map<string, number>;
  bindings: Map<string, Binding>;
  stars: string[];
  mainExport: string | null;
};

const isPython = (path: string): boolean => path.endsWith('.py');

/** Tests use everything, so what they use says little about how the parts fit together. */
export const isTest = (path: string): boolean =>
  /(?:^|\/)(?:tests?|test-d|__tests__|__mocks__|e2e|fixtures)\/|\.(?:test|spec|stories)\.\w+$|(?:^|\/)(?:test_[^/]*|[^/]*_test|conftest)\.py$/.test(
    path,
  );

function outsideNames(code: string, packages: Set<string>): string[] {
  for (const [, host = ''] of code.matchAll(SERVICE))
    if (!NOT_A_SERVICE.test(host)) packages.add(host.toLowerCase());
  return [...new Set([...packages].map((name) => name.slice(0, LONGEST_NAME)))].sort();
}

/**
 * Reads a repository into files, symbols and connections. Everything here comes from the code; nothing is guessed by
 * Claude. It keeps its thread busy, so the server calls it through `readApart`.
 */
export async function readFacts(dir: string, steps: Steps = NO_STEPS): Promise<Facts> {
  const paths = await listPaths(dir, steps);
  const { sources, leftOut } = await readSources(dir, paths, steps);
  steps.at(null);
  const settings = paths.filter((p) =>
    /(?:^|\/)(?:[jt]sconfig[^/]*\.json|package\.json|pyproject\.toml|setup\.(?:py|cfg)|requirements\.txt)$/.test(
      p,
    ),
  );
  const onMap = new Set(sources.map((source) => source.path));
  const known = [...new Set([...onMap, ...settings])];
  const inScripts = await scriptModules(known, (path) => readClean(dir, path), steps);
  steps.at(null);
  const inPython = pythonModules(known);
  // A settings file can be code that was left out, such as a generated setup.py. No connection may point at it.
  const find: ModuleFinder = (from, module) => {
    const target = (isPython(from) ? inPython : inScripts)(from, module);
    return target && 'file' in target && !onMap.has(target.file) ? null : target;
  };
  const linked = new Map<string, Linked>();
  const files: FileFacts[] = [];
  const connections = new Map<string, ConnectionFact>();
  const connect = (
    from: Place,
    to: Place,
    kind: 'import' | 'call',
    certainty: 'certain' | 'likely',
  ): void => {
    if (from.file === to.file) return;
    const key = [from.file, from.symbol, to.file, to.symbol, kind, certainty].join('\n');
    const existing = connections.get(key);
    if (existing) existing.weight++;
    else
      connections.set(key, {
        from: from.file,
        to: to.file,
        fromSymbol: from.symbol,
        toSymbol: to.symbol,
        kind,
        certainty,
        weight: 1,
      });
  };

  let unresolved = 0;
  for (const source of sources) {
    steps.at(source.path);
    const parsed = await parseFile(source.path, source.code);
    const link = linkImports(source, parsed, find);
    linked.set(source.path, link.file);
    unresolved += link.unresolved;
    for (const target of link.targets)
      connect({ file: source.path, symbol: null }, { file: target, symbol: null }, 'import', 'certain');
    files.push({
      ...source,
      misread: parsed.misread || !source.code,
      symbols: parsed.symbols,
      outside: outsideNames(source.code, link.outside),
    });
  }

  for (const file of linked.values()) {
    steps.at(file.source.path);
    for (const call of file.parsed.calls) {
      const found = resolveCall(linked, file, call);
      if (found)
        connect({ file: file.source.path, symbol: call.symbol }, found.place, 'call', found.certainty);
    }
  }
  steps.at(null);
  return {
    files,
    connections: [...connections.values()],
    misread: files.filter((f) => f.misread).length,
    unresolved,
    leftOut,
  };
}

function linkImports(
  source: SourceText,
  parsed: ParsedFile,
  find: ModuleFinder,
): { file: Linked; targets: string[]; outside: Set<string>; unresolved: number } {
  const python = isPython(source.path);
  const bindings = new Map<string, Binding>();
  const stars: string[] = [];
  const outside = new Set<string>();
  const targets: string[] = [];
  let unresolved = 0;
  for (const { from, names, reexport } of parsed.imports) {
    const target = find(source.path, from);
    const hits = new Set<string>();
    for (const { local, name } of names) {
      // `from package import module` brings in a file, not a name inside the package.
      const module =
        python && name !== '*'
          ? find(source.path, from.endsWith('.') ? from + name : `${from}.${name}`)
          : null;
      if (module && 'file' in module) {
        hits.add(module.file);
        bindings.set(local, { local, name: '*', file: module.file });
      } else if (target && 'file' in target) {
        hits.add(target.file);
        if (local === '*') stars.push(target.file);
        else if (python || !reexport || local !== name || !bindings.has(local))
          bindings.set(local, { local, name, file: target.file });
      }
    }
    if (hits.size === 0 && target && 'file' in target) hits.add(target.file);
    targets.push(...hits);
    if (hits.size > 0) continue;
    if (target && 'outside' in target) {
      if (!(python ? PYTHON_BUILTIN : NODE_BUILTIN).has(target.outside)) outside.add(target.outside);
    } else if (
      !/^(?:node|bun|virtual|https?):|\.(?!(?:[cm]?[jt]sx?|py)$)\w{2,5}(?:\?.*)?$/.test(from) ||
      python
    )
      unresolved++;
  }
  const byName = new Map(parsed.symbols.map((symbol, i) => [symbol.name, i] as const).reverse());
  const mainExport =
    /^[ \t]*export\s+default\s+(?:async\s+)?(?:abstract\s+)?(?:function(?:\s*\*\s*|\s+)|class\s+)?([\w$]+)/m.exec(
      source.code,
    )?.[1] ?? null;
  return { file: { source, parsed, byName, bindings, stars, mainExport }, targets, outside, unresolved };
}

/** Follows a name to where it is defined. A null symbol means the module itself, or something in it that isn't a function or class. */
function resolveName(
  files: Map<string, Linked>,
  path: string,
  name: string,
  local: boolean,
  seen = new Set<string>(),
): Place | null {
  const file = files.get(path);
  if (!file || seen.has(`${path}\n${name}`)) return null;
  seen.add(`${path}\n${name}`);
  const wanted = name === 'default' && !local ? file.mainExport : name;
  const symbol = wanted === null ? undefined : file.byName.get(wanted);
  if (symbol !== undefined) return { file: path, symbol };
  const binding = file.bindings.get(wanted ?? name);
  if (binding) {
    if (binding.name === '*') return { file: binding.file, symbol: null };
    return (
      resolveName(files, binding.file, binding.name, false, seen) ?? { file: binding.file, symbol: null }
    );
  }
  if (local && !isPython(path)) return null;
  for (const star of file.stars) {
    const found = resolveName(files, star, name, false, seen);
    if (found) return found;
  }
  return null;
}

type Found = { place: Place; certainty: 'certain' | 'likely' } | null;

function resolveCall(files: Map<string, Linked>, file: Linked, { name, on, symbol }: CallFact): Found {
  const path = file.source.path;
  const hidden = (word: string): boolean =>
    symbol !== null && (file.parsed.hiddenNames[symbol]?.has(word) ?? false);
  const member = (place: Place | null, certainty: 'certain' | 'likely'): Found => {
    const target = place && files.get(place.file);
    if (!place || !target || place.symbol === null) return null;
    const owner = target.parsed.symbols[place.symbol];
    const method = owner?.kind === 'class' ? target.byName.get(`${owner.name}.${name}`) : undefined;
    return method === undefined ? null : { place: { file: place.file, symbol: method }, certainty };
  };

  if (on === null) {
    const place = hidden(name) ? null : resolveName(files, path, name, true);
    return place?.symbol === null || !place ? null : { place, certainty: 'certain' };
  }
  // Methods of the same class are in the same file, which needs no connection.
  if (['this', 'self', 'cls'].includes(on)) return null;
  const variable = on.startsWith('this.') ? on.slice(5) : on;
  if (variable === on && !hidden(on)) {
    const binding = file.bindings.get(on);
    const place = resolveName(files, path, on, true);
    if (place?.symbol === null) {
      const inModule = files.get(place.file)?.byName.get(name);
      if (binding?.name === '*') {
        const target = resolveName(files, place.file, name, false);
        return target && target.symbol !== null ? { place: target, certainty: 'certain' } : null;
      }
      // An imported object: a function by this name in its file is probably the one.
      return inModule === undefined
        ? null
        : { place: { file: place.file, symbol: inModule }, certainty: 'likely' };
    }
    const direct = member(place, 'certain');
    if (direct) return direct;
  }
  const className = file.parsed.variableClasses.get(variable);
  return className === undefined ? null : member(resolveName(files, path, className, true), 'likely');
}
