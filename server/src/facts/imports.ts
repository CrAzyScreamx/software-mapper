/** One imported module. `names` maps the name used in the file to its name in the module; `*` is the module itself. */
export type ImportFact = { from: string; names: { local: string; name: string }[]; reexport: boolean };

const withoutComments = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ')
    .replace(/(^|\s)\/\/.*$/gm, '$1')
    // The patterns below get slow on long runs of spaces.
    .replace(/\s+/g, ' ');

function parseList(list: string, between: RegExp): { local: string; name: string }[] {
  return list.split(',').flatMap((part) => {
    const [name, local] = part
      .trim()
      .replace(/^type\s+/, '')
      .split(between);
    return name ? [{ name, local: local ?? name }] : [];
  });
}

function parseScript(text: string): ImportFact[] {
  const clean = withoutComments(text);
  const from = /(["'])([^"']+)\1\s*\)?\s*(?:(?:with|assert)\s*\{[^}]*\})?\s*;?\s*$/.exec(clean)?.[2];
  if (!from) return [];
  const reexport = clean.trimStart().startsWith('export');
  const names = parseList(/\{([^}]*)\}\s*from\b/.exec(clean)?.[1] ?? '', /\s+as\s+/);
  const whole = /\*\s*as\s+([\w$]+)/.exec(clean)?.[1];
  if (whole) names.push({ local: whole, name: '*' });
  else if (reexport && /\*\s*from\b/.test(clean)) names.push({ local: '*', name: '*' });
  const main = /^\s*import\s+(?:type\s+)?([\w$]+)\s*(?:,|from\b|=)/.exec(clean)?.[1];
  if (main) names.push({ local: main, name: 'default' });
  return [{ from, names, reexport }];
}

function parsePython(text: string): ImportFact[] {
  const clean = text.replace(/#.*$/gm, '').replace(/[()\\\s]+/g, ' ');
  const from = /^\s*from\s+([.\s]*[\w.]*)\s+import\s+([\s\S]+)$/.exec(clean);
  if (from?.[1] && from[2]) {
    // Everything a Python file imports can be imported again from it.
    return [{ from: from[1].replace(/\s/g, ''), names: parseList(from[2], /\s+as\s+/), reexport: true }];
  }
  return parseList(clean.replace(/^\s*import\s+/, ''), /\s+as\s+/).map(({ name, local }) => ({
    from: name,
    names: [{ local, name: '*' }],
    reexport: false,
  }));
}

export const parseImport = (text: string, python: boolean): ImportFact[] =>
  python ? parsePython(text) : parseScript(text);
