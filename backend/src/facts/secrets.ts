const HIDDEN = '[hidden]';

// Every repeat below has a most: one that starts again at each letter takes minutes on a long text.
// "pass" alone is part of many words, such as "bypass" and "passed".
const NAME =
  '(?:password|passwd|pwd|passphrase|(?:(?<![a-z])|db|user|smtp|mail|redis|admin|root|my)pass(?![a-z])|secret|token|credentials?|api_?key|(?:access|private|client|auth|encryption|signing|secret|master|account)_?key|connection_?string|authorization)';
/** What is about a secret and holds none: `token_url`, `password_field`. */
const ABOUT =
  '(?:urls?|uri|names?|types?|fields?|ids?|length|size|paths?|files?|headers?|labels?|expir\\w*|ttl|prefix|suffix|hint|error|message|count|limit|param|column|placeholder|regex|pattern|policy|rules?|env|scopes?|algorithm)(?![a-z])';
/** `passwords`, `password1`, `apiKeyProd`, `API_KEY_ACME`. */
const ENDING = `(?:s(?![a-z]))?(?:[_-]?(?:\\d{1,3}|(?:prod|production|dev|staging|stage|test|live|local|old|new|default|value)(?![a-z]))|_(?!${ABOUT})[a-z0-9]{1,12})?`;
// A name in an address ("/reset?token=" + x) is followed by the end of a string, not the start of one.
const NOT_IN_ADDRESS = String.raw`(?<![?&][\w-]{0,40})`;
const SEPARATOR = String.raw`(?:['"\]]{0,4}\s{0,100}(?::\s{0,20}[\w.<>| ]{1,80}?\s{0,20}=|[:=]{1,3}|\?\?|\|\|)|["'],)\s{0,200}(?!(?:"""|''')(?<=:\s{0,100}\n\s{0,100}(?:"""|''')))`;
const NAMED = `${NOT_IN_ADDRESS}${NAME}${ENDING}${SEPARATOR}`;
/** `Buffer.from(`, `atob(`, `new SecretStr(`: what is inside is still the secret. */
const DECODER = String.raw`(?:(?:new\s{1,5})?(?:[\w.()]{0,40}\.)?(?:from|atob|btoa|b64decode|decode|encode|string|str|bytes|secretstr|secret)\(\s{0,100})?`;
/** `setPassword('…')` and `.password('…')`. A call such as `getToken('name')` gets the name of one. */
const SETTER = String.raw`(?:\b(?:set|with)\w{0,20}|\.)${NAME}\(\s{0,100}`;
const ANY_TEXT = String.raw`"(?:\\[\s\S]|[^"\n\\]){0,1000}"|'(?:\\[\s\S]|[^'\n\\]){0,1000}'|${'`'}(?:\\[\s\S]|[^${'`'}\\]){0,1000}${'`'}`;

/** Formats that are secrets wherever they appear. */
const KNOWN = [
  // Up to its end line, or without one as far as it looks like a key. It never runs into the next key.
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----(?:(?!-----BEGIN)[A-Za-z0-9+/=\s\\"'`,:-]){40,}?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|(?=-----BEGIN)|(?![A-Za-z0-9+/=\s\\"'`,:-]))/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bgh[a-z]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_\w{20,}/g,
  /\bglpat-[\w-]{16,}/g,
  /\bsk-[\w-]{16,}/g,
  /\b[srp]k_(?:live|test)_\w{10,}/g,
  /\bwhsec_\w{16,}/g,
  /\bxox[a-z]-[\w-]{10,}/g,
  /\bhooks\.slack\.com\/services\/[\w/]+/g,
  /\bdiscord(?:app)?\.com\/api\/webhooks\/[\w/-]+/g,
  /\bAIza[\w-]{30,}/g,
  /\bya29\.[\w.-]{20,}/g,
  /\bGOCSPX-[\w-]{20,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\bpypi-[\w-]{30,}/g,
  /\bhf_[A-Za-z0-9]{20,}/g,
  /\bSG\.[\w-]{16,}\.[\w-]{16,}/g,
  /\beyJ[\w-]{8,4000}\.[\w-]{8,4000}\.[\w-]*/g,
];

/** Nothing may follow the list in this pattern: then it never has to try again with less. */
const NAMED_LIST = new RegExp(`(${NAMED}[\\[({])((?:[^\\[\\](){}'"\`]+|${ANY_TEXT}){0,1000})`, 'gi');
/** `password = 'a' + 'b'`: every part. */
const NAMED_SUM = new RegExp(
  `(${NAMED}${DECODER})((?:${ANY_TEXT})(?:\\s{0,50}\\+\\s{0,50}(?:${ANY_TEXT})){1,50})`,
  'gi',
);
/** The key in `jwt.sign(data, 'key')`. */
const JWT_KEY =
  /(\bjwt\.(?:sign|verify|encode|decode)\([^'"`\n]{1,200},\s{0,50})(["'`])([^"'`\n]{4,1000})\2/gi;
const NAMED_STRING = new RegExp(
  `((?:${NAMED}${DECODER}|${SETTER})[a-z]{0,2})(?:("""|'''|\`)((?:\\\\[\\s\\S]|(?!\\2)[^\\\\])*)\\2|(["'])((?:\\\\[\\s\\S]|(?!\\4)[^\\n\\\\])*)\\4)`,
  'gi',
);
const NAMED_FALLBACK = new RegExp(
  `(${NAME}${ENDING}[^\\n"'\`]{0,40}?["'\`]?\\]?\\)?\\s{0,100}(?:\\?\\?|\\|\\||\\bor\\b)\\s{0,100})(["'\`])((?:\\\\.|(?!\\2)[^\\n\\\\])*)\\2`,
  'gi',
);
const NAMED_BARE = new RegExp(
  `(${NAME}${ENDING}\\s{0,100}[=:]\\s{0,100})([^\\s'"\`,;&(){}\\[\\]]{8,})`,
  'gi',
);
/** `user:password@`, up to the last `@` because a password can hold one. `localhost:3000/@x` is no login. */
const URL_LOGIN =
  /(\b[a-z][a-z0-9+.-]{0,30}:\/\/)([^\s/:'"`]{0,200}:(?!\d{1,5}\/)[^\s'"`]{0,500}|[^\s/@'"`]{1,500})@/gi;
const SCHEME = /\b(Bearer|Basic)(\s+)([A-Za-z0-9._~+/=-]{16,})/g;
const LONG_RUN = /[A-Za-z0-9+/_-]{32,}={0,2}/g;

const mark = (text: string): string => HIDDEN + '\n'.repeat(text.split('\n').length - 1);

function entropy(text: string): number {
  const counts = new Map<string, number>();
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) bits -= (count / text.length) * Math.log2(count / text.length);
  return bits;
}

function looksRandom(text: string): boolean {
  // The letters to make passwords from, each once and in order. A real key repeats some.
  if (/abcd/i.test(text) && new Set(text).size === text.length) return false;
  if (/^[0-9a-f]+$/i.test(text)) return /\d/.test(text) && /[a-f]/i.test(text);
  return (
    /[a-z]/.test(text) && /[A-Z]/.test(text) && (text.match(/\d/g)?.length ?? 0) >= 2 && entropy(text) >= 4.2
  );
}

/** Words that name a kind of secret, or the variable that holds one, rather than being one. */
const harmless = (value: string): boolean =>
  value.trim().length < 4 ||
  /^\[hidden\]\n*$/.test(value) ||
  // Case counts here: DATABASE_PASSWORD names a variable, correct_horse_battery is a password.
  /^[A-Z]+(?:_[A-Z]+)+$/.test(value) ||
  new RegExp(`^${NAME}s?$`, 'i').test(value) ||
  /^(?:string|number|text|(?:bearer|basic|token) ?|none|null|undefined|true|false)$/i.test(value);

function hideValue(value: string, quote: string): string {
  if (harmless(value)) return value;
  if (quote !== '`' && !value.includes('${')) return mark(value);
  return value.replace(/\$\{[^}]{0,500}\}|(?:(?!\$\{)[\s\S])+/g, (part) =>
    part.startsWith('${') || harmless(part) ? part : mark(part),
  );
}

/** Hides the texts in `{ prod: 'a', "dev": 'b' }` or `['a', 'b']`, but not a name in front of its colon. */
const hideList = (list: string): string =>
  list.replace(new RegExp(ANY_TEXT, 'g'), (text, at: number) => {
    const quote = text.charAt(0);
    const end = at + text.length;
    return /^\s*:/.test(list.slice(end, end + 20))
      ? text
      : quote + hideValue(text.slice(1, -1), quote) + quote;
  });

/** For names of files: only formats that are certainly a key, because long names often look random. */
export const holdsKey = (text: string): boolean => KNOWN.some((pattern) => text.search(pattern) >= 0);

/**
 * Replaces everything that looks like a secret. Line numbers stay the same.
 * It prefers hiding a harmless text over letting a secret through.
 */
export function hideSecrets(text: string): string {
  let out = text;
  for (const pattern of KNOWN) out = out.replace(pattern, mark);
  out = out.replace(URL_LOGIN, (all, scheme: string, login: string) => {
    if (/^(?:\$\{[^}]*\}|\{[^}]*\}|[:%]|s)+$/.test(login)) return all;
    const colon = login.indexOf(':');
    return colon < 0
      ? login.length < 16
        ? all
        : `${scheme}${HIDDEN}@`
      : `${scheme}${login.slice(0, colon)}:${HIDDEN}@`;
  });
  out = out.replace(SCHEME, `$1$2${HIDDEN}`);
  out = out.replace(NAMED_LIST, (_, before: string, list: string) => before + hideList(list));
  out = out.replace(NAMED_SUM, (_, before: string, texts: string) => before + hideList(texts));
  out = out.replace(
    JWT_KEY,
    (_, before: string, quote: string, value: string) => before + quote + hideValue(value, quote) + quote,
  );
  out = out.replace(
    NAMED_STRING,
    (_, before: string, long?: string, longValue?: string, short?: string, shortValue?: string) => {
      const quote = long ?? short ?? '';
      return before + quote + hideValue(longValue ?? shortValue ?? '', quote) + quote;
    },
  );
  out = out.replace(
    NAMED_FALLBACK,
    (_, before: string, quote: string, value: string) => before + quote + hideValue(value, quote) + quote,
  );
  out = out.replace(NAMED_BARE, (all, before: string, value: string) =>
    /\d/.test(value) && /[a-z]/i.test(value) && !/^[\w$]+(?:\??\.[\w$]+)+$/.test(value)
      ? before + HIDDEN
      : all,
  );
  return out.replace(LONG_RUN, (run) => (looksRandom(run) ? HIDDEN : run));
}

// ---- Settings files: YAML, Docker, nginx, shell. Their values often have no quotes, and any word can be a password.

/** Wider than NAME, because here a line that says "pass" sets one. */
const SETTING =
  '[\\w.-]*(?:pass(?:word|wd|phrase)?|pwd|secret|token|credential|authorization|psk|salt|dsn|masterauth|(?:api|private|access|pre-?shared|shared|encryption|signing|master|auth|client|account|license|secret)[_-]?key)[\\w.-]*';
const NO_SECRET = new RegExp(
  `^(?:secrets|(?:proxy|fastcgi|uwsgi|scgi|grpc|memcached)_pass|.*(?:bypass|compass|passenger|passive|passthrough|pass_\\w*header).*|.*[_.-]${ABOUT})$`,
  'i',
);
/** `password: value` and `ENV PASSWORD value` at the start of a line: everything after it. */
const SETTING_LINE = new RegExp(
  `^([ \\t]*(?:#+[ \\t]*)?(?:-[ \\t]+)?(?:(?:export|set|env|arg|local|readonly)[ \\t]+)*["']?\\$?)(${SETTING})(["']?[ \\t]*(?:[:=][ \\t]*|[ \\t]))(.*)$`,
  'i',
);
const VALUE = `(?:"[^"]*"|'[^']*'|(?:\\$\\{\\{[^}]*\\}\\}|\\$\\{[^}]*\\}|[^\\s,;}\\]"'])+)`;
/** The same in the middle of a line: `{ user: a, password: b }`, `-e PASSWORD=b`, `--password b`, `["--password", "b"]`. */
const SETTING_INSIDE = new RegExp(
  `((?:--(${SETTING})(?:[ \\t=]+|["'][ \\t]*,[ \\t]*)|(?<![\\w$.{-])(${SETTING})["']?[ \\t]*[:=][ \\t]*))(${VALUE})`,
  'gi',
);
/** Commands that take a password without naming it. */
const COMMANDS = [
  /((?:^|\s)(?:-u|--user)[ =]*["']?[^\s:"'$]+:)([^\s"']+)/g,
  /(\bredis-cli\b.*?\s-a\s+|\bredis-cli\b.*?["']-a["']\s*,\s*)([^\s,\]]+)/g,
  /(\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump)\b.*?\s-p)([^\s"',]+)/g,
  /(\bsshpass\s+-p\s*)(\S+)/g,
  /(\b(?:echo|printf)\s+)("[^"]*"|'[^']*'|\S+)(?=.*--password-stdin)/g,
  /(\b(?:Bearer|Basic)\s+)([^\s"',;]+)/g,
];
/** Hashes of passwords, which can be guessed from. */
const HASH = /\${1,2}(?:apr1|2[abxy]|[156]|argon2\w*)\$[^\s"',]+/g;
const DEFAULT = new RegExp(`(\\$\\{${SETTING}:?[-=])([^}]+)(?=\\})`, 'gi');
/** In lists such as those of Kubernetes, the name and the value stand on lines of their own. */
const ITS_NAME = /^\s*(?:-\s+)?(?:name|key):\s*["']?([\w.-]+)["']?\s*$/i;
const ITS_VALUE = /^(\s*(?:-\s+)?value:\s*)(.+)$/i;
const HAS_NAME = /^[\s-]*["']?[\w.-]+["']?\s*(?::(?:\s|$)|=\s*[^\s=])/;
const BLOCK = /^(?:[&!]\S+\s+)*[|>][+-]?\d?\s*(?:#.*)?$/;
/** Nobody writes longer lines by hand, and on one made for it these patterns would take minutes. */
const LONGEST_LINE = 1000;

const isSetting = (name: string): boolean =>
  new RegExp(`^${SETTING}$`, 'i').test(name) && !NO_SECRET.test(name);

/** What a line may say about a secret without holding it: a reference, a switch or a permission. */
const refers = (value: string): boolean =>
  /^(?:~|null|none|true|false|yes|no|on|off|read|write|inherit|required|\[hidden\])?$/i.test(
    value
      .replace(/\s+#.*$/, '')
      .replace(/\$\{\{[^}]*\}\}|\$\{\w+(?::?\?[^}]*)?\}|\$\w+/g, '')
      .replace(/\b(?:Bearer|Basic)\b/g, '')
      .replace(/["',;]/g, '')
      .trim(),
  );

/** A Kubernetes secret names its values freely, so nothing in it can be told apart. */
export const isSecretStore = (text: string): boolean =>
  /^[ \t]*["']?kind["']?[ \t]*:[ \t]*["']?(?:Secret|SecretList)\b/m.test(text) ||
  text.startsWith('$ANSIBLE_VAULT');

/** `hideSecrets` for settings files. Line numbers stay the same. */
export function hideSettings(text: string): string {
  /** The secret whose value goes on below it: every deeper line, or only those that don't name something themselves. */
  let open: { indent: number; whole: boolean } | null = null;
  let named = '';
  const short = text
    .split('\n')
    .map((line) => (line.length > LONGEST_LINE ? HIDDEN : line))
    .join('\n');
  return hideSecrets(short)
    .split('\n')
    .map((line) => {
      if (!line.trim()) return line;
      const indent = line.length - line.trimStart().length;
      if (open) {
        const item = /^\s*-\s/.test(line);
        const inside = indent > open.indent || (indent === open.indent && item);
        if (inside && (open.whole || !HAS_NAME.test(line)))
          return line.slice(0, indent) + (item ? '- ' : '') + HIDDEN;
        open = null;
      }
      const value = ITS_VALUE.exec(line);
      if (value && isSetting(named)) {
        const [, start = '', found = ''] = value;
        if (BLOCK.test(found)) open = { indent, whole: true };
        else if (!refers(found)) return start + HIDDEN;
      }
      named = ITS_NAME.exec(line)?.[1] ?? (value ? '' : named);
      const [, before = '', name = '', between = '', rest = ''] = SETTING_LINE.exec(line) ?? [];
      if (name && !NO_SECRET.test(name)) {
        if (BLOCK.test(rest) || (between.includes(':') && /^(?:#.*)?$/.test(rest)))
          open = { indent, whole: BLOCK.test(rest) };
        else if (!refers(rest)) return before + name + between + HIDDEN;
      }
      const shown = line
        .replace(HASH, HIDDEN)
        .replace(DEFAULT, `$1${HIDDEN}`)
        .replace(
          SETTING_INSIDE,
          (all: string, start: string, flag: string | undefined, key: string | undefined, found: string) =>
            NO_SECRET.test(flag ?? key ?? '') || refers(found) ? all : start + HIDDEN,
        );
      return COMMANDS.reduce(
        (now, command) =>
          now.replace(command, (all: string, start: string, found: string) =>
            refers(found) ? all : start + HIDDEN,
          ),
        shown,
      );
    })
    .join('\n');
}
