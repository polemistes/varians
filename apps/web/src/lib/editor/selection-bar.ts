/**
 * Where the row of commands over a selection stands, in the workbench and in
 * the edition editor alike. One works downwards, so the line above has been
 * dealt with: the row stands over it. In the first line of the pane, where
 * there is no room above, it stands below. It moves with the text, and is not
 * shown while the selection is out of sight.
 */

/** A box on the screen, in pixels of the window. */
export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Between the row and the words. */
const GAP = 4;
/** Between the row and the sides of the pane. */
const SIDE = 8;

/**
 * The top left corner of a row of `size` over `selection` in `pane`, the part
 * of the window the text is seen in; null while the selection is out of sight.
 */
export function selectionBarAt(
  selection: Box,
  pane: Box,
  size: { width: number; height: number },
): { top: number; left: number } | null {
  if (selection.bottom <= pane.top || selection.top >= pane.bottom) return null;
  const above = selection.top - GAP - size.height;
  const below = selection.bottom + GAP;
  const fits = (top: number) => top >= pane.top && top + size.height <= pane.bottom;
  // A selection that fills the pane has no room on either side: the row lies over its first line in sight.
  const top = fits(above) ? above : fits(below) ? below : pane.top + GAP;
  const furthest = Math.max(pane.left + SIDE, pane.right - SIDE - size.width);
  return { top, left: Math.min(Math.max(selection.left, pane.left + SIDE), furthest) };
}
