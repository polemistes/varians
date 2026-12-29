/**
 * Where the row of commands over a selection stands, in the workbench and in
 * the edition editor alike, and when it takes a click. One works downwards,
 * so the line above has been dealt with and the next has not: the row stands
 * over the selection and never reaches below it. It moves with the text, and
 * is not shown while the selection is out of sight.
 */

/** A box on the screen, in pixels of the window. */
export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Place {
  top: number;
  left: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Between the row and the words. */
const GAP = 4;
/** Between the row and the sides of the pane. */
const SIDE = 8;

/**
 * The top left corner of a row of `size` over `selection` in `pane`, the part
 * of the window the text is seen in; null while the selection is out of sight.
 * A text begins low enough in its pane for the row to stand over its first
 * line. Where a line is the first in sight because the text has been scrolled,
 * the row stands over the head of the pane; and where the selection begins
 * out of sight above, at the top of the pane, over the selected words
 * themselves, and slides away over the head with the last line of them.
 */
export function selectionBarAt(selection: Box, pane: Box, size: Size): Place | null {
  if (selection.bottom <= pane.top || selection.top >= pane.bottom) return null;
  const top =
    selection.top >= pane.top
      ? selection.top - GAP - size.height
      : Math.min(pane.top + GAP, selection.bottom - size.height);
  const furthest = Math.max(pane.left + SIDE, pane.right - SIDE - size.width);
  return { top, left: Math.min(Math.max(selection.left, pane.left + SIDE), furthest) };
}

/** Nobody has seen the row and aimed at it in less, in milliseconds. */
const SEEN = 300;
/** The time within which two clicks are a double-click, on the slower settings. */
const DOUBLE_CLICK = 600;

/**
 * For how long a row that has come to a place, or been moved there, lets the
 * clicks through to the text, in milliseconds: a click that comes sooner was
 * meant for the text that was seen there. Where the pointer was at the place
 * already, the click may be the second or third on a word.
 */
export function letsThrough(place: Place, size: Size, pointer: { x: number; y: number }): number {
  const under =
    pointer.x >= place.left &&
    pointer.x <= place.left + size.width &&
    pointer.y >= place.top &&
    pointer.y <= place.top + size.height;
  return under ? DOUBLE_CLICK : SEEN;
}
