import { expect, test } from 'vitest';
import { hideSecrets } from './secrets.ts';

// Put together here, so no scanner takes these made-up keys for real ones.
const fake = (...parts: string[]): string => parts.join('');
const RANDOM = 'q8Zr2LmX0vTn5KcW7yBd3HsJ9fGa4PeU';
const DIGITS = '0123456789';

test.each([
  ['GitHub', fake('gh', 'p_', RANDOM, 'abcd')],
  ['GitHub fine-grained', fake('github', '_pat_', RANDOM)],
  ['Anthropic', fake('sk-', 'ant-api03-', RANDOM)],
  ['AWS id', fake('AK', 'IA', 'IOSFODNN7EXAMPLF')],
  ['Stripe', fake('sk', '_live_', RANDOM)],
  ['Slack', fake('xo', 'xb-', DIGITS, '-', RANDOM)],
  ['Google', fake('AI', 'za', RANDOM, 'xyz')],
  ['npm', fake('np', 'm_', RANDOM, 'abcd')],
  ['JWT', fake('ey', 'JhbGciOiJIUzI1NiJ9', '.', 'eyJzdWIiOiIxMjM0In0', '.', RANDOM)],
  ['long random text', RANDOM],
  ['hex key', 'd41d8cd98f00b204e9800998ecf8427e'],
])('%s is hidden wherever it stands', (_, secret) => {
  for (const line of [
    `const x = '${secret}';`,
    `# ${secret}`,
    `call(\`${secret}\`)`,
    `x = {"a": "${secret}"}`,
  ]) {
    expect(hideSecrets(line)).not.toContain(secret);
  }
});

test.each([
  `const password = 'hunter2';`,
  `password: "hunter2"`,
  `{"db_password": "hunter2"}`,
  `connect(password='hunter2')`,
  `const apiKey: string = "hunter2"`,
  `process.env.API_KEY ?? 'hunter2'`,
  `os.getenv("SECRET", "hunter2")`,
  `os.environ.get("SECRET_KEY") or "hunter2"`,
  `config['client_secret'] = 'hunter2'`,
  `headers.set('Authorization', 'hunter2')`,
  `if (token === 'hunter2') {}`,
  `// password: hunter2x`,
  `"postgres://admin:hunter2@db.internal/app"`,
  `"https://x.test/?api_key=hunter2x&a=1"`,
  `PASSWORD = """hunter2"""`,
  `PASSWORD = b"hunter2"`,
  'const token = `hunter2${id}`',
  `API_KEY =\n  "hunter2"`,
  `const password = \`a\nhunter2\``,
  `DB_PASS = 'hunter2'`,
  `auth: { user: 'x', pass: 'hunter2' }`,
  `const password1 = 'hunter2'`,
  `API_KEY_PROD = 'hunter2'`,
  `apiKeyProd = 'hunter2'`,
  `const passwords = ['first-one', 'hunter2']`,
  `const TOKENS = { prod: 'hunter2' }`,
  `<Login password={'hunter2'} />`,
  `password = ("hunter2")`,
  `client.setPassword('hunter2')`,
  `const secret = Buffer.from('hunter2')`,
  `PASSWORD: Final = "hunter2"`,
  `password = 'a' + 'hunter2'`,
  `jwt.sign(data, 'hunter2')`,
  `mysql://root:a/hunter2@db.internal/app`,
  `mysql://root:a@hunter2@db.internal/app`,
  `PASSWORD = "sk-abcdefghijklmnopqrst.hunter2"`,
])('%s loses its value', (line) => {
  expect(hideSecrets(line)).not.toContain('hunter2');
  expect(hideSecrets(line)).toContain('[hidden]');
});

test.each(['correct_horse_battery', 'my_prod_pass', 'Winter_is_coming'])(
  'a password of words, %s, is hidden',
  (password) => {
    expect(hideSecrets(`const password = '${password}';`)).toBe("const password = '[hidden]';");
  },
);

// Each of these took from seconds to minutes, on the thread that also answers the pages.
test.each([
  ['one long word', 'a'.repeat(400_000)],
  ['zeros', `x = "${'A'.repeat(200_000)}"`],
  ['starts of tokens', '-eyJaaaaaaaa'.repeat(16_000)],
  ['lists that never close', `token=['a${"\\'token=[".repeat(50_000)}`],
])('%s are searched quickly', (_, text) => {
  const started = performance.now();
  hideSecrets(text);
  expect(performance.now() - started).toBeLessThan(5000);
});

test('a private key is hidden and the lines keep their numbers', () => {
  const key = [
    '-----BEGIN RSA PRIVATE',
    ' KEY-----\n',
    `${RANDOM}${RANDOM}\n`.repeat(3),
    '-----END RSA PRIVATE',
    ' KEY-----',
  ].join('');
  const text = `const a = \`${key}\`;\nafter();`;
  const hidden = hideSecrets(text);
  expect(hidden).not.toContain(RANDOM);
  expect(hidden.split('\n').indexOf('after();')).toBe(text.split('\n').indexOf('after();'));
});

test.each([
  `const token = getToken(request);`,
  `password = os.environ["DATABASE_PASSWORD"]`,
  `function check(password: string, token?: string) {}`,
  `type Login = { password: string; token: Token2 }`,
  `<input type="password" name="password" />`,
  `const path = '/reset?token=' + makeToken() + '&next=' + next;`,
  `def login() -> Token:\n    """Gives a token."""`,
  `{"password": password, "email": email}`,
  `headers.set('Authorization', \`Bearer \${token}\`)`,
  `const secret = config.auth.secret2;`,
  `const url = \`https://\${user}:\${password}@\${host}/\`;`,
  `import { TokenStore } from './token/store';`,
  `export function convertInternalConfigurationToExternalFormat() {}`,
  `const id = '123e4567-e89b-12d3-a456-426614174000';`,
  `password = os.environ["MY_DB_PASS"]`,
  `const token_url = 'https://x.test/a';`,
  `fetch('http://localhost:3000/@vite/client')`,
  `expect(result).toBe('pass')`,
  `const tokens = tokenize('hello world');`,
  `key.startsWith('-----BEGIN PRIVATE KEY-----') && read(key)`,
])('%s stays as it is', (line) => {
  expect(hideSecrets(line)).toBe(line);
});
