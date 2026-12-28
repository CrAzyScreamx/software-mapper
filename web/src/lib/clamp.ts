/** Cuts text after some lines. Browsers still need the old box properties for it. */
export const clamp = (lines: number) => ({
  display: '-webkit-box',
  WebkitLineClamp: String(lines),

  WebkitBoxOrient: 'vertical' as const,
  overflow: 'hidden',
});
