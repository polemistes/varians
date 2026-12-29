/**
 * Where the image of a page stands in the viewer, and the memory of it: the
 * next page is opened at the magnification of the one before, its top at the
 * top of the pane, and the same page again as it was left. Everything is
 * measured by the width of the page and not by the pixels of its image, so
 * that it holds from one library's images to another's.
 */

import { getContext, setContext } from 'svelte';

/** The part of a page in view, in widths of the page from its top left corner. */
export interface ImagePlace {
  /** The whole page is in view. */
  whole: boolean;
  left: number;
  top: number;
  /** How much of the page's width the pane is wide: 1 where the page just fills it, less where it is magnified. */
  width: number;
}

/** A place with the image it is on. */
export interface KeptPlace extends ImagePlace {
  image: string;
}

/** Parts of a page this small count as in view: the bounds are reckoned in floating point. */
const SLACK = 0.005;

/** The place of a view of a page `pageHeight` high, by the viewer's bounds. */
export function placeOf(
  bounds: { x: number; y: number; width: number; height: number },
  pageHeight: number,
): ImagePlace {
  return {
    whole:
      bounds.x <= SLACK &&
      bounds.y <= SLACK &&
      bounds.x + bounds.width >= 1 - SLACK &&
      bounds.y + bounds.height >= pageHeight - SLACK,
    left: bounds.x,
    top: bounds.y,
    width: bounds.width,
  };
}

/**
 * Where an image is opened, by the place kept from the one shown last: the
 * same image as it was left, another at the same magnification and distance
 * from the left with its top at the top. Null for the whole page, which is
 * also what follows a whole page.
 */
export function placeFor(image: string, kept: KeptPlace | null): ImagePlace | null {
  if (!kept || kept.whole) return null;
  const { left, top, width } = kept;
  return { whole: false, left, top: kept.image === image ? top : 0, width };
}

/** What a screen keeps of its image: the place it was last seen in. */
export interface PlaceMemory {
  get(): KeptPlace | null;
  set(place: KeptPlace): void;
}

function isKeptPlace(value: unknown): value is KeptPlace {
  const place = value as KeptPlace | null;
  return (
    typeof place === 'object' &&
    place !== null &&
    typeof place.image === 'string' &&
    typeof place.whole === 'boolean' &&
    [place.left, place.top, place.width].every((n) => Number.isFinite(n)) &&
    place.width > 0
  );
}

/** A memory that lasts as long as the screen, or, under a key, in this browser. */
export function placeMemory(key?: string): PlaceMemory {
  let kept: KeptPlace | null = null;
  let read = key === undefined;
  return {
    get() {
      if (!read) {
        read = true;
        try {
          const stored: unknown = JSON.parse(localStorage.getItem(key!) ?? 'null');
          if (isKeptPlace(stored)) kept = stored;
        } catch {
          // Nothing kept, or nothing that can be read: the whole page is shown.
        }
      }
      return kept;
    },
    set(place) {
      kept = place;
      read = true;
      if (key === undefined) return;
      try {
        localStorage.setItem(key, JSON.stringify(place));
      } catch {
        // The browser keeps nothing; it is kept for this visit.
      }
    },
  };
}

const CONTEXT = Symbol('the place of the image');

/** Called by a screen: the images shown in it are opened where the last one stood, also on the next visit. */
export function keepImagePlace(key: string): void {
  setContext(CONTEXT, placeMemory(key));
}

/** The memory of the screen a viewer stands in, or one of its own. */
export function imagePlaceMemory(): PlaceMemory {
  return getContext<PlaceMemory | undefined>(CONTEXT) ?? placeMemory();
}
