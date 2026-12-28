import { expect, test } from 'vitest';
import { parseEnv } from './env.ts';

const good = {
  DATABASE_URL: 'postgres://u:p@localhost/db',
  PUBLIC_URL: 'https://mapper.example.com/',
  ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};

test('fills in defaults and drops the slash after the address', () => {
  expect(parseEnv({ ...good, PORT: '' })).toMatchObject({
    PUBLIC_URL: 'https://mapper.example.com',
    PORT: 8787,
  });
});

test('names every wrong setting without showing its value', () => {
  const short = Buffer.from('too-short-key').toString('base64');
  const run = () => parseEnv({ PUBLIC_URL: 'https://a.example/path', ENCRYPTION_KEY: short });
  expect(run).toThrow(
    /DATABASE_URL is missing[^]*PUBLIC_URL must not have a path[^]*ENCRYPTION_KEY must be 32 bytes/,
  );
  expect(run).not.toThrow(short);
});
