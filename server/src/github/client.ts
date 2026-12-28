import { z } from 'zod';
import { env } from '../env.ts';

const TIMEOUT_MS = 20_000;

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(
      status === 0
        ? 'GitHub could not be reached. Try again in a moment.'
        : status === 404
          ? 'GitHub says this repository is not there, or the app may not read it.'
          : `GitHub refused the request (status ${status}).`,
    );
    this.status = status;
  }
}

type Call = { method?: 'GET' | 'POST'; token?: string; body?: unknown };

/** One call to GitHub's API. Errors never hold the token or GitHub's answer. */
export async function callGitHub<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  { method = 'GET', token, body }: Call = {},
): Promise<z.infer<Schema>> {
  let response: Response;
  let answer: unknown;
  try {
    response = await fetch(path.startsWith('/') ? `${env.GITHUB_API_URL}${path}` : path, {
      method,
      headers: {
        accept: path.startsWith('/') ? 'application/vnd.github+json' : 'application/json',
        'user-agent': 'software-mapper',
        'x-github-api-version': '2022-11-28',
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    answer = response.ok ? await response.json() : null;
  } catch {
    throw new GitHubError(0);
  }
  if (!response.ok) throw new GitHubError(response.status);
  const parsed = schema.safeParse(answer);
  if (!parsed.success) throw new Error(`GitHub's answer to ${path.split('?')[0] ?? ''} was not understood.`);
  return parsed.data;
}
