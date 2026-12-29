/**
 * Attachments for a field of a dialog that is not the first, or whose text is
 * to be selected: a dialog opens with the focus on its first field unless
 * focus is already inside, so a field that takes focus as it appears keeps it.
 */

/** Focuses the element as it appears. */
export function autofocus(node: HTMLElement): void {
  node.focus();
}

/** Focuses a text field as it appears and selects what it holds, for renaming. */
export function autoselect(node: HTMLElement): void {
  node.focus();
  if (node instanceof HTMLInputElement) node.select();
}
