/**
 * The screens that fill the window, and where the guide is about them. They
 * have no footer, and the guide is opened from them in a new tab, so that the
 * work stays where it was.
 */

/** The id of the guide's heading about a screen that fills the window; null on every other page. */
export function guideSection(pathname: string): 'transcribing' | 'the-editor' | null {
  if (pathname.startsWith('/transcriptions/')) return 'transcribing';
  if (/^\/editions\/[^/]+\/edit$/.test(pathname)) return 'the-editor';
  return null;
}

/** The guide as the menu under one's name opens it: at the section on the screen, else at its beginning. */
export function guideLink(pathname: string): { href: string; newTab: boolean } {
  const section = guideSection(pathname);
  return section ? { href: `/guide#${section}`, newTab: true } : { href: '/guide', newTab: false };
}
