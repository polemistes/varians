/**
 * What an item of a menu does, it does once the menu has closed and given
 * the focus back. A window it opens then takes the focus last, and has where
 * to give it back when it closes. `MenuContent` provides this to its items.
 */
import { getContext, setContext } from 'svelte';

/** Takes what an item does, for when the menu has closed. */
export type WhenClosed = (act: () => void) => void;

const KEY = Symbol('menu');

export function provideWhenClosed(whenClosed: WhenClosed): void {
  setContext(KEY, whenClosed);
}

/** For an item of a menu, as it is made. */
export function whenMenuClosed(): WhenClosed {
  return getContext<WhenClosed>(KEY);
}
