/**
 * The language of words in the editors: which languages a text has, which
 * one the words in hand share, and the operations that give words a
 * language or take it away. Pure.
 */

import { isToken, type Id, type Item, type Op, type Stream } from '@varians/core';

/** The languages of a text's words, in the order they first occur. */
export function languagesInOrder(items: readonly Item[]): string[] {
  const seen = new Set<string>();
  for (const item of items) if (isToken(item) && item.lang !== undefined) seen.add(item.lang);
  return [...seen];
}

/** The ids of every word of a stream, in order. */
export function wordIds(stream: Stream): Id[] {
  return stream.items.filter(isToken).map((item) => item.id);
}

/**
 * The language the words share: its tag, null where none of them has one,
 * undefined where they differ or there are none.
 */
export function sharedLanguage(stream: Stream, ids: readonly Id[]): string | null | undefined {
  const wanted = new Set(ids);
  let shared: string | null | undefined;
  let first = true;
  for (const item of stream.items) {
    if (!wanted.has(item.id) || !isToken(item)) continue;
    const lang = item.lang ?? null;
    if (first) {
      shared = lang;
      first = false;
    } else if (lang !== shared) return undefined;
  }
  return shared;
}

/**
 * Operations giving words a language, or with null taking theirs away: one
 * `set` for each word that has another.
 */
export function languageOps(stream: Stream, ids: readonly Id[], lang: string | null): Op[] {
  const wanted = new Set(ids);
  const ops: Op[] = [];
  for (const item of stream.items) {
    if (!wanted.has(item.id) || !isToken(item) || (item.lang ?? null) === lang) continue;
    ops.push({ t: 'set', id: item.id, fields: { lang } });
  }
  return ops;
}
