import type { Viewport } from '@xyflow/react';

export type Place = { x: number; y: number; w: number; h: number };
export type Frame = {
  /** The part of the page that shows the map. */
  width: number;
  height: number;
  /** Space around the map, partly under the switch and the zoom buttons. */
  side: number;
  top: number;
  bottom: number;
  /** The map with the space around it. */
  whole: { width: number; height: number };
};

/** One direction: the same offset when all of it is in sight, else the one that puts it in the middle. */
function along(
  offset: number,
  zoom: number,
  at: number,
  long: number,
  room: [number, number, number, number],
) {
  const [seen, before, after, whole] = room;
  const start = offset + at * zoom;
  if (start >= before && start + long * zoom <= seen - after) return offset;
  const [least, most] = [seen - (whole - before) * zoom, before * zoom];
  return least > most ? offset : Math.min(most, Math.max(least, seen / 2 - (at + long / 2) * zoom));
}

/** The view after moving as little as needed to show a box. The same object when it already shows. */
export function moveInto(view: Viewport, { x, y, w, h }: Place, frame: Frame): Viewport {
  const { zoom } = view;
  const { width, height, side, top, bottom, whole } = frame;
  const next = {
    x: along(view.x, zoom, x, w, [width, side, side, whole.width]),
    y: along(view.y, zoom, y, h, [height, top, bottom, whole.height]),
    zoom,
  };
  return next.x === view.x && next.y === view.y ? view : next;
}
