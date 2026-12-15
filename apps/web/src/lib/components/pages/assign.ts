/**
 * Which page each of several image files goes to when they are added to a
 * witness's pages at once: the pages that have no image, in order, taking
 * the files in the order of their names, and a new page for every file left
 * when those are used up. Pure, so that the list of files can show before
 * anything is sent where each one will go.
 */

import { sortByName } from './labels';

/** What the assignment needs of a page. */
export interface PageSlot {
  id: string;
  label: string;
  /** Null when the page has no image. */
  imageKind: string | null;
}

/** A file and the page it goes to, or null where it becomes a new page. */
export interface Placement<T> {
  file: T;
  page: PageSlot | null;
}

/**
 * The pages that take an image: those without one, in the order of the
 * pages, from the page `from` on (from the first page when `from` is null or
 * is not among the pages). A `from` that has an image itself begins the run
 * at the next page without one.
 */
export function emptyPagesFrom(pages: readonly PageSlot[], from: string | null): PageSlot[] {
  const start =
    from === null
      ? 0
      : Math.max(
          0,
          pages.findIndex((p) => p.id === from),
        );
  return pages.slice(start).filter((p) => p.imageKind === null);
}

/**
 * The files in the order of their names, each with the page it goes to: the
 * first file to the first page without an image from `from` on, the second
 * to the next, and so on; a file after the last such page, or every file
 * where there is no page to give, with null for a new page.
 */
export function placeFiles<T extends { name: string }>(
  files: readonly T[],
  pages: readonly PageSlot[],
  from: string | null,
): Placement<T>[] {
  const free = emptyPagesFrom(pages, from);
  return sortByName(files).map((file, i) => ({ file, page: free[i] ?? null }));
}
