/**
 * Where the rows of a long list stand, when only those in view are drawn:
 * each row's height is measured once it has been drawn and estimated until
 * then, and a row's place is the sum of the heights before it. Pure.
 */

/** Where each row begins, and after the last where the list ends: one more than there are rows. */
export function offsetsOf(count: number, heightAt: (index: number) => number): Float64Array {
  const out = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) out[i + 1] = out[i]! + heightAt(i);
  return out;
}

/** The row at a height from the top of the list: the last that begins at it or above it. The first or the last row for a height outside the list; -1 where there is none. */
export function rowAt(offsets: Float64Array, y: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  while (lo < hi) {
    const middle = Math.ceil((lo + hi) / 2);
    if (offsets[middle]! <= y) lo = middle;
    else hi = middle - 1;
  }
  return Math.min(lo, offsets.length - 2);
}

/** The rows to draw for a view of the list, from the first up to but not the last: those that show, and those within `margin` above and below. */
export function rowsInView(
  offsets: Float64Array,
  top: number,
  height: number,
  margin = 0,
): [from: number, to: number] {
  if (offsets.length < 2) return [0, 0];
  return [rowAt(offsets, top - margin), rowAt(offsets, top + height + margin) + 1];
}

/** How far to scroll so that a row is in view: no further than needed, and to its beginning where it is higher than the view. */
export function scrollToRow(
  offsets: Float64Array,
  index: number,
  top: number,
  height: number,
): number {
  const [begins, ends] = [offsets[index]!, offsets[index + 1]!];
  if (begins < top || ends - begins > height) return begins;
  return ends > top + height ? ends - height : top;
}

/**
 * The row a view is held by when the rows change: the first in view, or
 * where that is gone the first after it that is still there, by its key,
 * with how far below the top of the view it stood. Null where none is left.
 */
export function heldRow(
  before: readonly string[],
  offsets: Float64Array,
  top: number,
  now: ReadonlyMap<string, number>,
): { index: number; below: number } | null {
  const first = rowAt(offsets, top);
  for (let i = Math.max(first, 0); i < before.length; i++) {
    const index = now.get(before[i]!);
    // One further down takes the place at the top of the view.
    if (index !== undefined) return { index, below: i === first ? offsets[i]! - top : 0 };
  }
  return null;
}
