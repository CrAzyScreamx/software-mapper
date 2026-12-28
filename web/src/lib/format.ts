export const number = (n: number) => n.toLocaleString('en-US');
export const money = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const count = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
export const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const paragraphs = (text: string) => text.split(/\n+/).filter((line) => line.trim());

export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** Accepts `2026-12` or a name that is ready to show. */
export const monthName = (month: string) =>
  /^\d{4}-\d{2}/.test(month)
    ? new Date(`${month.slice(0, 7)}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long' })
    : month;

const relative = new Intl.RelativeTimeFormat('en-US');
export function ago(iso: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return relative.format(-minutes, 'minute');
  if (minutes < 60 * 24) return relative.format(-Math.floor(minutes / 60), 'hour');
  return relative.format(-Math.floor(minutes / 60 / 24), 'day');
}

/** Short names for files, with the folder added when two files share a name. */
export function shortNames(paths: string[]) {
  const seen = new Map<string, number>();
  for (const path of paths) seen.set(fileName(path), (seen.get(fileName(path)) ?? 0) + 1);
  return paths.map((path) =>
    (seen.get(fileName(path)) ?? 0) > 1 ? path.split('/').slice(-2).join('/') : fileName(path),
  );
}

export const weekly = (use: number) => `${Math.round(use * 100)}% of your weekly Claude use is gone`;
