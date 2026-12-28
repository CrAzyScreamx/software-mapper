import { rm } from 'node:fs/promises';
import { afterAll } from 'vitest';
import { writeFiles } from '../facts/samples/write.ts';
import { createFakeGitHub, type FakeGitHub } from './fake.ts';

/** A fake GitHub for one test file. Without a folder, `ada/shop` holds one small file. */
export async function startFakeGitHub(folder?: string): Promise<FakeGitHub> {
  const files = folder ?? (await writeFiles({ 'index.ts': 'export const one = 1;\n' }));
  const github = await createFakeGitHub({ 'ada/shop': files });
  await rm(files, { recursive: true, force: true });
  afterAll(github.close);
  return github;
}
