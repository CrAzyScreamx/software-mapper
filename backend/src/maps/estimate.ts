import type { Estimate } from 'shared/api';
import { usualPrice } from '../claude/price.ts';
import { isCode, linesPerFolder } from '../facts/files.ts';
import { isTest } from '../facts/read.ts';
import { readApart } from '../facts/reader.ts';
import { CODE_CHARACTERS, MOST_FUNCTIONS, TEST_CHARACTERS } from './explain.ts';
import { makeUnits } from './group.ts';

const CHARACTERS_PER_LINE = 34;
/** Code per function that is worth a sentence. */
const FUNCTION_CHARACTERS = 900;
const MOST_COMPONENTS = 64;
const MOST_TEST_COMPONENTS = 3;

type Size = { units: number; files: number; characters: number };

/** Set from two real builds of `ky` (36,783 lines), and since then a sentence for each function added: 45 tokens. */
function price(code: Size, tests: Size): number {
  if (code.files + tests.files === 0) return 0;
  const explaining = ({ files, characters }: Size, components: number, room: number): number =>
    components === 0
      ? 0
      : components *
        usualPrice(
          Math.min(characters / components, room * 0.8) + 5500,
          500 +
            25 * Math.min(60, files / components) +
            (room === TEST_CHARACTERS
              ? 0
              : 45 * Math.min(MOST_FUNCTIONS, Math.min(characters / components, room) / FUNCTION_CHARACTERS)),
        );
  const units = code.units + tests.units;
  const total =
    usualPrice(units * 60 + 1500, units * 5 + 600) +
    explaining(
      code,
      Math.min(MOST_COMPONENTS, Math.ceil(Math.max(code.units / 3, code.files / 9))),
      CODE_CHARACTERS,
    ) +
    explaining(tests, Math.min(MOST_TEST_COMPONENTS, Math.ceil(tests.units / 10)), TEST_CHARACTERS);
  return Math.ceil(total * 100) / 100;
}

/** From a real copy. Reads the files, asks Claude nothing. */
export async function estimateBuild(dir: string): Promise<Pick<Estimate, 'lines' | 'cost' | 'folders'>> {
  const all = (await readApart('sources', dir)).sources.filter((file) => file.code);
  // Settings alone make no map.
  const sources = all.some((file) => isCode(file.path)) ? all : [];
  const units = makeUnits(sources);
  const size = (tests: boolean): Size => {
    const files = sources.filter((file) => isTest(file.path) === tests);
    return {
      units: units.filter((unit) => unit.files.every(isTest) === tests).length,
      files: files.length,
      characters: files.reduce((sum, file) => sum + file.code.length, 0),
    };
  };
  return {
    lines: sources.reduce((sum, file) => sum + file.lines, 0),
    cost: price(size(false), size(true)),
    folders: linesPerFolder(sources),
  };
}

/** For the list of repositories, where only the size is known. */
export function guessCost(lines: number): number {
  if (lines <= 0) return 0;
  // Tiny repositories have many short files, and it is parts that cost money there, not lines.
  const files = Math.max(20, Math.ceil(lines / 120));
  const units = files <= 60 ? files : Math.min(200, Math.max(20, files / 5));
  return price(
    { units, files, characters: lines * CHARACTERS_PER_LINE },
    { units: 0, files: 0, characters: 0 },
  );
}
