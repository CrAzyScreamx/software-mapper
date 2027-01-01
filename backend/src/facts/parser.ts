import { isCode } from './files.ts';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { Language, Parser, Query } from 'web-tree-sitter';
import type { Node, QueryMatch } from 'web-tree-sitter';
import { parseImport } from './imports.ts';
import type { ImportFact } from './imports.ts';

export type SymbolFact = {
  name: string;
  kind: 'function' | 'class' | 'method';
  startLine: number;
  endLine: number;
};
/** `on` is what the name was called on: `save` in `save.all()`, or null for a plain call. */
export type CallFact = { name: string; on: string | null; symbol: number | null };
export type ParsedFile = {
  misread: boolean;
  symbols: SymbolFact[];
  imports: ImportFact[];
  calls: CallFact[];
  /** Names given a new meaning inside a symbol, so a call to one says nothing about the file's own names. */
  hiddenNames: Set<string>[];
  /** Variables whose class is visible in the code: `user` in `const user = new User()`. */
  variableClasses: Map<string, string>;
  /** `HonoBase` in `export { Hono as HonoBase }`, with the name it has in the file. */
  renamed: Map<string, string>;
};

const JS_DEFINITIONS = `
(function_declaration name: (identifier) @name) @function
(generator_function_declaration name: (identifier) @name) @function
(class_declaration name: (type_identifier) @name) @class
(abstract_class_declaration name: (type_identifier) @name) @class
(method_definition name: [(property_identifier) (private_property_identifier)] @name) @method
(public_field_definition name: [(property_identifier) (private_property_identifier)] @name value: [(arrow_function) (function_expression)]) @method
(variable_declarator name: (identifier) @name value: [(arrow_function) (function_expression) (generator_function)]) @function
(variable_declarator name: (identifier) @name value: (class)) @class
(program (lexical_declaration (variable_declarator name: (identifier) @name value: (call_expression arguments: (arguments . [(arrow_function) (function_expression)]))) @function))
(program (export_statement (lexical_declaration (variable_declarator name: (identifier) @name value: (call_expression arguments: (arguments . [(arrow_function) (function_expression)]))) @function)))
(import_statement) @import
(export_statement source: (string)) @import
(export_statement !source (export_clause (export_specifier name: (_) @inside alias: _ @outside)))
(call_expression function: (identifier) @call)
(call_expression function: (member_expression object: [(identifier) (this)] @on property: (property_identifier) @call))
(call_expression function: [(identifier) (import)] @loader arguments: (arguments . (string) @source))
(variable_declarator name: (_) @bound value: (call_expression function: (identifier) @loader arguments: (arguments . (string) @source)))
(call_expression function: (member_expression object: (member_expression object: (this) property: (property_identifier) @field) property: (property_identifier) @call))
(new_expression constructor: (identifier) @call)
(required_parameter pattern: (identifier) @local)
(optional_parameter pattern: (identifier) @local)
(shorthand_property_identifier_pattern) @local
(arrow_function parameter: (identifier) @local)
(variable_declarator name: (identifier) @local)
(variable_declarator name: (identifier) @variable value: (new_expression constructor: (identifier) @of))
(required_parameter pattern: (identifier) @variable type: (type_annotation (type_identifier) @of))
(variable_declarator name: (identifier) @variable type: (type_annotation (type_identifier) @of))
(public_field_definition name: (property_identifier) @variable type: (type_annotation (type_identifier) @of))
(public_field_definition name: (property_identifier) @variable value: (new_expression constructor: (identifier) @of))`;

const JSX = `
(jsx_opening_element name: (identifier) @call)
(jsx_self_closing_element name: (identifier) @call)
(jsx_opening_element name: (member_expression object: (identifier) @on property: (property_identifier) @call))
(jsx_self_closing_element name: (member_expression object: (identifier) @on property: (property_identifier) @call))`;

const PYTHON = `
(function_definition name: (identifier) @name) @function
(class_definition name: (identifier) @name) @class
(import_statement) @import
(import_from_statement) @import
(call function: (identifier) @call)
(call function: (attribute object: (identifier) @on attribute: (identifier) @call))
(call function: (attribute object: (attribute object: (identifier) @self attribute: (identifier) @field) attribute: (identifier) @call) (#eq? @self "self"))
(decorator (identifier) @call)
(decorator (attribute object: (identifier) @on attribute: (identifier) @call))
(parameters (identifier) @local)
(typed_parameter . (identifier) @local)
(default_parameter name: (identifier) @local)
(typed_default_parameter name: (identifier) @local)
(lambda_parameters (identifier) @local)
(assignment left: (identifier) @local)
(for_statement left: (identifier) @local)
(as_pattern_target (identifier) @local)
(assignment left: (identifier) @variable right: (call function: (identifier) @of))
(assignment left: (attribute attribute: (identifier) @variable) right: (call function: (identifier) @of))
(typed_parameter . (identifier) @variable type: (type (identifier) @of))`;

type Reader = (code: string) => ParsedFile;

async function loadReader(wasm: string, source: string, python: boolean): Promise<Reader> {
  const language = await Language.load(await readFile(createRequire(import.meta.url).resolve(wasm)));
  const parser = new Parser();
  parser.setLanguage(language);
  const query = new Query(language, source);
  const read: Reader = (code) => {
    const tree = parser.parse(code);
    if (!tree) throw new Error('The parser gave no result.');
    try {
      return collect(query.matches(tree.rootNode), tree.rootNode.hasError, python);
    } finally {
      tree.delete();
    }
  };
  if (python) return read;
  return (code) => {
    const first = read(code);
    if (!first.misread) return first;
    const second = read(inOlderWords(code));
    return second.misread ? first : second;
  };
}

/**
 * Valid TypeScript that this parser doesn't know, in words that it does: `export type *`, and forms of a function
 * type on lines of their own without a semicolon between them. Every character keeps its place.
 */
const inOlderWords = (code: string): string =>
  code
    .replaceAll('export type *', 'export      *')
    .replace(/([^\n=(,|&:?>]|[^=]>)(\n[ \t]{0,40})[ \t](?=<[\w\n])/g, '$1$2;');

let readers: Promise<{ ts: Reader; tsx: Reader; python: Reader }> | undefined;

export const loadReaders = (): NonNullable<typeof readers> => (readers ??= startReaders());

async function startReaders(): Promise<{ ts: Reader; tsx: Reader; python: Reader }> {
  await Parser.init();
  const [ts, tsx, python] = await Promise.all([
    loadReader('tree-sitter-typescript/tree-sitter-typescript.wasm', JS_DEFINITIONS, false),
    loadReader('tree-sitter-typescript/tree-sitter-tsx.wasm', JS_DEFINITIONS + JSX, false),
    loadReader('tree-sitter-python/tree-sitter-python.wasm', PYTHON, true),
  ]);
  return { ts, tsx, python };
}

const NOTHING: ParsedFile = {
  misread: true,
  symbols: [],
  imports: [],
  calls: [],
  hiddenNames: [],
  variableClasses: new Map(),
  renamed: new Map(),
};

/** Reads one file. A file the parser can't handle comes back empty and marked, never as an error. */
export async function parseFile(path: string, code: string): Promise<ParsedFile> {
  if (!isCode(path)) return { ...NOTHING, misread: false };
  const { ts, tsx, python } = await loadReaders();
  const reader = path.endsWith('.py') ? python : /\.[cm]?ts$/.test(path) ? ts : tsx;
  try {
    return reader(code);
  } catch {
    return NOTHING;
  }
}

type Definition = SymbolFact & { start: number; end: number };

function collect(matches: QueryMatch[], misread: boolean, python: boolean): ParsedFile {
  const found = matches.map(
    (match) =>
      Object.fromEntries(match.captures.map((c) => [c.name, c.node])) as Partial<Record<string, Node>>,
  );
  const all: Definition[] = [];
  const imports: ImportFact[] = [];
  const bound = new Set(found.flatMap((node) => (node.bound && node.source ? [node.source.startIndex] : [])));
  for (const node of found) {
    if (node.import) imports.push(...parseImport(node.import.text, python));
    if (node.loader && node.source && ['require', 'import'].includes(node.loader.text)) {
      if (!node.bound && bound.has(node.source.startIndex)) continue;
      imports.push({
        from: node.source.text.slice(1, -1),
        names: requiredNames(node.bound?.text ?? ''),
        reexport: false,
      });
    }
    const whole = node.function ?? node.class ?? node.method;
    if (!whole || !node.name) continue;
    const outer =
      whole.parent &&
      /^(?:decorated_definition|export_statement|lexical_declaration)$/.test(whole.parent.type)
        ? whole.parent
        : whole;
    const kind = node.class ? 'class' : node.method ? 'method' : 'function';
    all.push({
      name: node.name.text,
      kind,
      startLine: outer.startPosition.row + 1,
      endLine: outer.endPosition.row + 1,
      start: whole.startIndex,
      end: whole.endIndex,
    });
  }

  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Definition[] = [];
  const inner: Definition[] = [];
  for (const definition of all) {
    const owner = kept.findLast((k) => k.start <= definition.start && k.end >= definition.end);
    if (owner?.start === definition.start) continue;
    if (!owner) {
      // A method outside a known class belongs to an object, which has no name of its own.
      kept.push(definition.kind === 'method' ? { ...definition, kind: 'function' } : definition);
    } else if (owner.kind === 'class') {
      kept.push({
        ...definition,
        name: `${owner.name}.${definition.name}`,
        kind: definition.kind === 'class' ? 'class' : 'method',
      });
    } else inner.push(definition);
  }

  const at = symbolFinder(kept);
  const hiddenNames = kept.map(() => new Set<string>());
  for (const { start, name, kind } of inner) {
    const owner = at(start);
    if (owner !== null && kind !== 'method') hiddenNames[owner]?.add(name);
  }
  const calls: CallFact[] = [];
  const classes = new Map<string, string | null>();
  for (const node of found) {
    if (node.call)
      calls.push({
        name: node.call.text,
        on: node.field ? `this.${node.field.text}` : (node.on?.text ?? null),
        symbol: at(node.call.startIndex),
      });
    if (node.local && !inFunctionType(node.local)) {
      const owner = at(node.local.startIndex);
      const symbol = owner === null ? undefined : kept[owner];
      if (owner !== null && symbol && symbol.kind !== 'class' && symbol.start !== node.local.startIndex)
        hiddenNames[owner]?.add(node.local.text);
    }
    if (node.variable && node.of) {
      const name = node.variable.text;
      classes.set(name, classes.has(name) && classes.get(name) !== node.of.text ? null : node.of.text);
    }
  }
  const renamed = new Map(
    found.flatMap(({ inside, outside }) => (inside && outside ? [[outside.text, inside.text]] : [])),
  );
  const variableClasses = new Map(
    [...classes].filter((entry): entry is [string, string] => entry[1] !== null),
  );
  const symbols = kept.map(({ name, kind, startLine, endLine }) => ({ name, kind, startLine, endLine }));
  return { misread, symbols, imports, calls, hiddenNames, variableClasses, renamed };
}

/** `next` in `(next: () => void) => void` is only a word in a type. Nothing in the code is called that. */
const inFunctionType = (name: Node): boolean => name.parent?.parent?.parent?.type === 'function_type';

/** The names in `const x = require()` or `const { a, b: c } = require()`. */
function requiredNames(pattern: string): { local: string; name: string }[] {
  if (/^[\w$]+$/.test(pattern)) return [{ local: pattern, name: '*' }];
  return [...pattern.matchAll(/(?<![\w$])([\w$]+)(?:\s*:\s*([\w$]+))?\s*(?=[,}])/g)].map(
    ([, name = '', local]) => ({
      name,
      local: local ?? name,
    }),
  );
}

/** Finds the innermost symbol around a position. Symbols are sorted and nest at most a few levels. */
function symbolFinder(symbols: Definition[]): (position: number) => number | null {
  return (position) => {
    let low = 0;
    let high = symbols.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((symbols[middle]?.start ?? Infinity) <= position) low = middle + 1;
      else high = middle;
    }
    for (let i = low - 1; i >= 0; i--) if ((symbols[i]?.end ?? 0) > position) return i;
    return null;
  };
}
