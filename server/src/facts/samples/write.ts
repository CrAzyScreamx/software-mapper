import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** Writes files into a new temporary folder, for tests. */
export async function writeFiles(files: Record<string, string>, dir?: string): Promise<string> {
  const root = dir ?? (await mkdtemp(join(tmpdir(), 'mapper-sample-')));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

/** The sample repositories live in one text file each, so our own checks don't read them as our code. */
export async function writeSample(name: 'shop' | 'booking'): Promise<string> {
  const text = await readFile(new URL(`${name}.txt`, import.meta.url), 'utf8');
  const files = text.replaceAll('\r\n', '\n').split(/^=== /m).slice(1);
  return writeFiles(
    Object.fromEntries(
      files.map((file) => [file.slice(0, file.indexOf('\n')), file.slice(file.indexOf('\n') + 1)]),
    ),
  );
}
