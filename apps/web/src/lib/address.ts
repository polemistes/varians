import { replaceState } from '$app/navigation';

/**
 * Take parameters out of the address of the page shown: an address that asks
 * for a window to be opened has been heard. A page opened by such an address
 * is mounted before the router is ready to change it, so it is done after.
 */
export function dropParams(...names: string[]): void {
  setTimeout(() => {
    const url = new URL(location.href);
    for (const name of names) url.searchParams.delete(name);
    replaceState(url, {});
  });
}
