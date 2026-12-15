/**
 * The languages of a text: a word may carry its own (`Token.lang`) and need
 * not, and a text has those its words have.
 */

import type { Item, Token } from './items.ts';

/**
 * The languages the words have, those of more words first, the one met first
 * where two have as many. Words without a language are not counted.
 */
export function languagesOf(items: Iterable<Item | Token>): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.kind !== 'token' || item.lang === undefined) continue;
    counts.set(item.lang, (counts.get(item.lang) ?? 0) + 1);
  }
  // A Map keeps the order in which its keys were first set, and the sort is stable.
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([lang]) => lang);
}

/**
 * BCP 47's tag for an undetermined language. The TEI and Leiden+ write it on
 * a word without a language where the text around it declares one, and
 * read it back as no language.
 */
export const UNDETERMINED_LANGUAGE = 'und';

/**
 * The language a word says it is in where the text around it is in
 * `around`: nothing where the two agree, the word's own where it has
 * another, and `und` where it has none and the text has one.
 */
export function ownLanguage(
  lang: string | undefined,
  around: string | undefined,
): string | undefined {
  if (lang === around) return undefined;
  return lang ?? UNDETERMINED_LANGUAGE;
}

/** A language tag as read from a file: `und` is no language. */
export function statedLanguage(lang: string | undefined): string | undefined {
  return lang === UNDETERMINED_LANGUAGE ? undefined : lang;
}
