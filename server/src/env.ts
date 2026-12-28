import { z } from 'zod';

const origin = z
  .url({ protocol: /^https?$/ })
  .refine((url) => new URL(url).pathname === '/', 'must not have a path')
  .transform((url) => new URL(url).origin);

const envSchema = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must start with postgres://'),
  PUBLIC_URL: origin,
  ENCRYPTION_KEY: z
    .base64('must be base64')
    .refine((key) => Buffer.from(key, 'base64').length === 32, 'must be 32 bytes in base64'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  DATA_DIR: z.string().min(1).default('data'),
  /** Only changed for tests against a fake GitHub. */
  GITHUB_URL: origin.default('https://github.com'),
  GITHUB_API_URL: origin.default('https://api.github.com'),
});

export type Env = z.infer<typeof envSchema>;

/** Throws one message that names every setting to fix, without repeating their values. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  // `PORT=` in a .env file means "not set".
  const given = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(given);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join('.');
    return `- ${name} ${given[name] === undefined ? 'is missing' : issue.message}`;
  });
  throw new Error(`Fix these settings, then start again (see .env.example):\n${problems.join('\n')}`);
}

function load(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

export const env = load();
