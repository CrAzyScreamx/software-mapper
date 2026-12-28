export const HIDDEN = '[hidden]';

const NAME =
  '(?:password|passwd|pwd|passphrase|secret|token|credentials?|api_?key|(?:access|private|client|auth|encryption|signing|secret|master|account)_?key|connection_?string|authorization)';
// A name in an address ("/reset?token=" + x) is followed by the end of a string, not the start of one.
const NOT_IN_ADDRESS = String.raw`(?<![?&][\w-]*)`;
const SEPARATOR = String.raw`(?:['"\]]*\s*(?::\s*[\w.<>| ]+?\s*=|[:=]{1,3}|\?\?|\|\|)|["'],)\s*(?!(?<=:\s*\n\s*)(?:"""|'''))`;

/** Formats that are secrets wherever they appear. */
const KNOWN = [
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[A-Za-z0-9+/=\s\\"'`,:-]{40,}?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[A-Za-z0-9+/=\s\\"'`,:-]{40,}/g,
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
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g,
];

const NAMED_STRING = new RegExp(
  `(${NOT_IN_ADDRESS}${NAME}${SEPARATOR}[a-z]{0,2})(?:("""|'''|\`)((?:\\\\[\\s\\S]|(?!\\2)[\\s\\S])*)\\2|(["'])((?:\\\\[\\s\\S]|(?!\\4)[^\\n\\\\])*)\\4)`,
  'gi',
);
const NAMED_FALLBACK = new RegExp(
  `(${NAME}[^\\n"'\`]{0,40}?["'\`]?\\]?\\)?\\s*(?:\\?\\?|\\|\\||\\bor\\b)\\s*)(["'\`])((?:\\\\.|(?!\\2)[^\\n\\\\])*)\\2`,
  'gi',
);
const NAMED_BARE = new RegExp(`(${NAME}\\s*[=:]\\s*)([^\\s'"\`,;&(){}\\[\\]]{8,})`, 'gi');
const URL_LOGIN = /(\b[a-z][a-z0-9+.-]*:\/\/)([^\s/@'"`]+)@/gi;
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
  if (/^[0-9a-f]+$/i.test(text)) return /\d/.test(text) && /[a-f]/i.test(text);
  return (
    /[a-z]/.test(text) && /[A-Z]/.test(text) && (text.match(/\d/g)?.length ?? 0) >= 2 && entropy(text) >= 4.2
  );
}

/** Words that name a kind of secret, or the variable that holds one, rather than being one. */
const harmless = (value: string): boolean =>
  value.trim().length < 4 ||
  value.startsWith(HIDDEN) ||
  new RegExp(`^${NAME}s?$`, 'i').test(value) ||
  /^(?:string|number|text|(?:bearer|basic|token) ?|none|null|undefined|true|false|[A-Z]+(?:_[A-Z]+)+)$/i.test(
    value,
  );

function hideValue(value: string, quote: string): string {
  if (harmless(value)) return value;
  if (quote !== '`' && !value.includes('${')) return mark(value);
  return value.replace(/\$\{[^}]*\}|(?:(?!\$\{)[\s\S])+/g, (part) =>
    part.startsWith('${') || harmless(part) ? part : mark(part),
  );
}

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
