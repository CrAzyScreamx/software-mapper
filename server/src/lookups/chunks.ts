type Range = { name: string; startLine: number; endLine: number };
export type Piece = { startLine: number; endLine: number; names: string; text: string };

const MOST_LINES = 60;
const FEW_LINES = 12;
/** Postgres refuses more than 1 MB of search data for one piece, and lines can be very long. */
const MOST_CHARACTERS = 100_000;

/** `getUserName` and `user_name` as words, so a question in plain English finds them. */
export function words(name: string): string {
  return name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

// A cut through an emoji leaves half a character, which Postgres refuses.
const cut = (text: string): string => text.slice(0, MOST_CHARACTERS).toWellFormed();

/** Cuts a file at its functions and classes. Together the pieces hold every line once, unless one is extremely long. */
export function cutFile(path: string, content: string, symbols: Range[]): Piece[] {
  const lines = content.replace(/\n$/, '').split('\n');
  const starts = [...new Set([1, ...symbols.map((symbol) => symbol.startLine)])]
    .filter((line) => line <= lines.length)
    .sort((a, b) => a - b);
  const pieces: { start: number; end: number }[] = [];
  starts.forEach((start, i) => {
    const end = (starts[i + 1] ?? lines.length + 1) - 1;
    const last = pieces.at(-1);
    // Small neighbors stay together: a two-line function says little by itself.
    if (
      last &&
      end - last.start < MOST_LINES / 2 &&
      (last.end - last.start < FEW_LINES || end - start < FEW_LINES)
    )
      last.end = end;
    else
      for (let from = start; from <= end; from += MOST_LINES)
        pieces.push({ start: from, end: Math.min(end, from + MOST_LINES - 1) });
  });
  // Every symbol visits only its own pieces. Looking through all of them for each piece takes minutes on a long file.
  const pieceAt = new Int32Array(lines.length + 2);
  pieces.forEach(({ start, end }, at) => pieceAt.fill(at, start, end + 1));
  const inside: string[][] = pieces.map(() => []);
  for (const { name, startLine, endLine } of symbols)
    for (let at = pieceAt[startLine] ?? pieces.length; (pieces[at]?.start ?? Infinity) <= endLine; at++)
      inside[at]?.push(name);
  return pieces.flatMap(({ start, end }, at) => {
    const text = lines.slice(start - 1, end).join('\n');
    if (!text.trim()) return [];
    const names = [path, ...(inside[at] ?? [])];
    return [
      {
        startLine: start,
        endLine: end,
        names: cut(`${names.join(' ')} ${names.map(words).join(' ')}`),
        text: cut(text),
      },
    ];
  });
}
