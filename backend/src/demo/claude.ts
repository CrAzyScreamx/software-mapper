import { setTimeout as sleep } from 'node:timers/promises';
import type { FakeAnswer, FakeCall } from '../claude/fake.ts';

/** The source to give to `fakeClaude`: it runs this file in a program of its own, like Claude Code. */
export const DEMO_CLAUDE = `export { default } from ${JSON.stringify(import.meta.url)};`;

const PREFIXES = new Set(['src', 'apps', 'packages']);

const title = (words: string): string => {
  const text = words.replaceAll(/[-_]/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** By folder: `apps/api/src/auth/session.ts` goes to the component Auth in the system Api. */
function group(input: string): FakeAnswer {
  const systems = new Map<string, Map<string, number[]>>();
  for (const [, id, path = ''] of input.matchAll(/^ {2}(\d+),([^,]+),/gm)) {
    const folders = path
      .split('/')
      .slice(0, -1)
      .filter((folder) => !PREFIXES.has(folder));
    const system = title(folders[0] ?? 'main');
    const component = title(folders.length > 1 ? (folders.at(-1) ?? '') : `${system} entry`);
    const components = systems.get(system) ?? new Map<string, number[]>();
    components.set(component, [...(components.get(component) ?? []), Number(id)]);
    systems.set(system, components);
  }
  const output = [...systems].map(([name, components]) => ({
    name,
    explanation: `The code in the ${name.toLowerCase()} folder.`,
    components: [...components].map(([component, ids]) => ({ name: component, ids })),
  }));
  return { output: { systems: output }, cost: 0.03 };
}

/** Only says what it can read off the code, so a changed file gives a changed text. */
function explain(input: string): FakeAnswer {
  const name = /^component: (.*)$/m.exec(input)?.[1] ?? '';
  const files = input.split(/^--- file \d+\n/m).slice(1);
  const namesIn = (code: string) =>
    [...code.matchAll(/^(?:export )?(?:default )?(?:async )?(?:function|class|def) (\w+)/gm)].map(
      ([, found]) => found ?? '',
    );
  const list = (names: string[]) => (names.length === 0 ? 'no functions or classes' : names.join(', '));
  return {
    output: {
      explanation: `${name} is a made-up explanation from the demo's stand-in for Claude. It read ${files.length} files, and found ${list(files.flatMap(namesIn))}.`,
      files: files.map((code, id) => ({ id, text: `Holds ${list(namesIn(code)).slice(0, 300)}.` })),
      functions: files.flatMap((code, file) =>
        namesIn(code).map((found) => ({ file, name: found, text: `Made up: does ${found}.` })),
      ),
    },
    cost: 0.02,
  };
}

export default async function answer({ input, instructions, env }: FakeCall): Promise<FakeAnswer> {
  if ((env.ANTHROPIC_API_KEY ?? env.CLAUDE_CODE_OAUTH_TOKEN ?? '').includes('wrong'))
    return { cost: 0, result: { is_error: true, api_error_status: 401, result: 'Invalid API key' } };
  await sleep(Number(env.DEMO_DELAY ?? 0));
  const given = instructions.startsWith('Group') ? group(input) : explain(input);
  return env.CLAUDE_CODE_OAUTH_TOKEN === undefined ? given : { ...given, weekly: 0.4 };
}
