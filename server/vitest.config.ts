import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://mapper:mapper@127.0.0.1:5455/mapper_test';

export default defineConfig({
  test: {
    // Copying a repository takes about a second on Windows, and far longer while the computer is busy.
    testTimeout: 60_000,
    include: ['src/**/*.test.ts'],
    env: {
      TEST_DATABASE_URL,
      DATABASE_URL: TEST_DATABASE_URL,
      PUBLIC_URL: 'http://mapper.test',
      ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      DATA_DIR: join(tmpdir(), 'software-mapper-test'),
    },
  },
});
