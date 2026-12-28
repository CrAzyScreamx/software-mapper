import type { ApiError } from 'shared/api';

/** The owner signed out here. */
export const SIGNED_OUT = 'mapper:signed-out';
/** The server no longer knows this browser, for example after signing out in another tab. */
export const SESSION_ENDED = 'mapper:session-ended';

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(signal && { signal }),
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new Error('Can’t reach the server. Check that it is running.');
  }
  if (response.status === 401) window.dispatchEvent(new Event(SESSION_ENDED));
  if (!response.ok) {
    const answer = (await response.json().catch(() => null)) as ApiError | null;
    throw new Error(answer?.error ?? 'Something went wrong on the server. Try again.');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  delete: (path: string) => request<undefined>('DELETE', path),
};

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Try again.';
