/** For values that always exist here, which the types can't show. */
export function sure<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('A value that should exist is missing.');
  return value;
}
