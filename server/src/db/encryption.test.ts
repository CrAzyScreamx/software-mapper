import { expect, test } from 'vitest';
import { decrypt, encrypt } from './encryption.ts';

test('a value comes back only unchanged and for its own purpose', () => {
  const stored = encrypt('sécret', 'a');
  expect(stored).not.toBe(encrypt('sécret', 'a'));
  expect(decrypt(stored, 'a')).toBe('sécret');
  expect(() => decrypt(stored, 'b')).toThrow('could not be read');
  const changed = Buffer.from(stored, 'base64');
  changed[changed.length - 1] = (changed.at(-1) ?? 0) ^ 1;
  expect(() => decrypt(changed.toString('base64'), 'a')).toThrow('could not be read');
});
