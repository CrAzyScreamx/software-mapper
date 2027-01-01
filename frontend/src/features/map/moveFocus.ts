import type { KeyboardEvent } from 'react';

/** Arrow keys move to the closest box in that direction. */
export function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    event.key
  ];
  const here = (event.target as HTMLElement).closest<HTMLElement>('button, a');
  if (!direction || !here || event.ctrlKey || event.metaKey || event.altKey) return;
  const [dx, dy] = direction as [number, number];
  const at = here.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const box of event.currentTarget.querySelectorAll<HTMLElement>(
    '.react-flow__node :is(button, a:not([href^="#"]))',
  )) {
    const to = box.getBoundingClientRect();
    const [x, y] = [
      to.left + to.width / 2 - at.left - at.width / 2,
      to.top + to.height / 2 - at.top - at.height / 2,
    ];
    const forward = x * dx + y * dy;
    const distance = forward + 3 * Math.abs(x * dy + y * dx);
    if (box !== here && forward > 1 && distance < least) [best, least] = [box, distance];
  }
  if (!best) return;
  event.preventDefault();
  best.focus();
}
