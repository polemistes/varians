/**
 * The words lit in a facsimile: the frames drawn around them, and how much of
 * the image is shown with them. In pixels of the image. Pure.
 */
import { rectOf, type Rect, type ZoneGeometry } from '@varians/core';
import type { ImageSize } from './types';

/** A frame, turned as the box it is around where that stands on a sloping line. */
export interface Frame extends Rect {
  /** Degrees clockwise about its centre. */
  rotate: number;
}

/** A pixel of the scan is shown at most this large: a word brought any nearer is only coarser. */
export const LARGEST = 1.5;

/** The line shown around the words, in heights of the line: before and after them, and above and below. */
const BESIDE = 2;
const ABOVE = 1.5;

function boxOf(geometry: ZoneGeometry, { width, height }: ImageSize): Frame | null {
  const rect = rectOf(geometry);
  if (!rect) return null;
  return {
    x: rect.x * width,
    y: rect.y * height,
    w: rect.w * width,
    h: rect.h * height,
    rotate: geometry.rotate ?? 0,
  };
}

function around(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}

/** Whether two boxes are of words side by side on one line, with no more than a space between them. */
function besides(a: Frame, b: Frame): boolean {
  if (a.rotate !== 0 || b.rotate !== 0) return false;
  const low = Math.min(a.h, b.h);
  const shared = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const apart = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
  return shared > low / 2 && apart < low / 2;
}

/** The frames around some words: one around those that stand side by side, so that no line is drawn between them. */
export function framesAround(zones: readonly ZoneGeometry[], image: ImageSize): Frame[] {
  const frames: Frame[] = [];
  const boxes = zones.flatMap((zone) => boxOf(zone, image) ?? []);
  for (const box of boxes.sort((a, b) => a.x - b.x || a.y - b.y)) {
    const at = frames.findIndex((frame) => besides(frame, box));
    if (at < 0) frames.push(box);
    else frames[at] = { ...around(frames[at]!, box), rotate: 0 };
  }
  return frames;
}

/**
 * What of the image to show for some words, in a view of this size: all of
 * them, with some of the line around them, as large as fits, but no larger
 * than the scan is worth. The words stand in the middle, or nearer an edge of
 * the page, so that the view is not filled with what is beside it. With
 * `scale` (pixels on the screen for one of the image) the image keeps its
 * size, also where the words do not all fit, and begins with the first of
 * them. Null where nothing is lit.
 */
export function viewOf(
  zones: readonly ZoneGeometry[],
  image: ImageSize,
  view: ImageSize,
  scale?: number,
): Rect | null {
  const boxes = zones.flatMap((zone) => boxOf(zone, image) ?? []);
  if (boxes.length === 0 || view.width <= 0 || view.height <= 0) return null;
  const words = boxes.reduce<Rect>(around, boxes[0]!);
  const heights = boxes.map((box) => box.h).sort((a, b) => a - b);
  const line = heights[Math.floor(heights.length / 2)]!;
  const wanted = { w: words.w + 2 * BESIDE * line, h: words.h + 2 * ABOVE * line };
  const fits = Math.min(view.width / wanted.w, view.height / wanted.h, LARGEST);
  const at = scale ?? fits;
  const shown = { w: view.width / at, h: view.height / at };
  const place = (start: number, length: number, size: number, whole: number, beside: number) => {
    // Longer than the view: from their beginning.
    const from = length > size ? start - Math.min(beside, size / 4) : start - (size - length) / 2;
    if (size >= whole) return (whole - size) / 2;
    return Math.min(Math.max(from, 0), whole - size);
  };
  return {
    x: place(words.x, words.w, shown.w, image.width, line),
    y: place(words.y, words.h, shown.h, image.height, line),
    ...shown,
  };
}

/** Whether all of some words are in view already. */
export function inView(zones: readonly ZoneGeometry[], image: ImageSize, shown: Rect): boolean {
  return zones
    .flatMap((zone) => boxOf(zone, image) ?? [])
    .every(
      (box) =>
        box.x >= shown.x &&
        box.y >= shown.y &&
        box.x + box.w <= shown.x + shown.w &&
        box.y + box.h <= shown.y + shown.h,
    );
}
