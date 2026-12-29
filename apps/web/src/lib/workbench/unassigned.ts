/**
 * Unassigning words in the workbench: words that belong to no segment while
 * the one around them runs on, such as the names of speakers, and giving them
 * back to it. Pure.
 */

import {
  isBreak,
  isLetter,
  isObj,
  isToken,
  isUnassigned,
  segmentAt,
  unassignedWord,
  words,
  type Id,
  type Item,
  type Op,
  type Stream,
} from '@varians/core';
import { UNPLACED } from '$lib/editor/page';

/** The items a command on these concerns: every part of each word, on whatever line or page, and the gaps among them. */
export function wholeWords(stream: Stream, ids: readonly Id[]): Id[] {
  const wanted = new Set(ids);
  const out = new Set<Id>();
  for (const word of words(stream))
    if (word.tokens.some((t) => wanted.has(t.id))) for (const t of word.tokens) out.add(t.id);
  for (const item of stream.items)
    if (isObj(item) && item.type === 'gap' && wanted.has(item.id)) out.add(item.id);
  return stream.items.flatMap((item) => (out.has(item.id) ? [item.id] : []));
}

/** Whether all of these items are unassigned; false where there are none. */
export function allUnassigned(stream: Stream, ids: readonly Id[]): boolean {
  const wanted = new Set(ids);
  const items = stream.items.filter((item) => wanted.has(item.id));
  return items.length > 0 && items.every(isUnassigned);
}

/** The operations that unassign these items, or assign them to the segment they stand in again. */
export function unassignOps(stream: Stream, ids: readonly Id[], unassign: boolean): Op[] {
  const wanted = new Set(ids);
  return stream.items
    .filter((item) => !isBreak(item) && wanted.has(item.id) && isUnassigned(item) !== unassign)
    .map((item) => ({ t: 'set', id: item.id, fields: { unassigned: unassign ? true : null } }));
}

/**
 * Items that were cut, as they are pasted: an unassigned word that carried the
 * beginning of a segment for a word that was not cut with it does not bring it
 * along, that word having taken it when the other was cut.
 */
export function cutApart(items: readonly Item[]): Item[] {
  const last = items.findLastIndex((item) => !isBreak(item) && !isUnassigned(item));
  return items.map((item, k) => {
    if (k <= last || isBreak(item) || !item.segment) return item;
    const { segment: _segment, ...rest } = item;
    return rest as Item;
  });
}

/**
 * What two words must have the same to be written alike: the letters, with
 * their accents and capitals. Punctuation beside a word is stored with it and
 * is no part of how it is written; a word without letters is all of it.
 */
function lettersOf(form: string): string {
  const letters = Array.from(form.normalize('NFD'))
    .filter((char) => isLetter(char) || /\p{M}/u.test(char))
    .join('');
  return letters === '' ? form : letters;
}

/** A place where a word stands: its line, what of it stands before and after, and where that is. */
export interface WordPlace {
  /** Every part of the word. */
  tokenIds: Id[];
  before: string;
  word: string;
  after: string;
  /** The segment the line has at the word: of an unassigned one, the next that the line has. */
  segmentId: Id | null;
  /** The page it stands on, or `'unplaced'`. */
  view: string;
  /** The number of the line on its page. */
  line: number;
}

/**
 * The words of a transcript written as `form` is, that are to be unassigned
 * (`unassign`: those that are not yet) or assigned again (those that are),
 * without those of `except`: each in its line, in the order of the text.
 */
export function writtenAlike(
  stream: Stream,
  form: string,
  unassign: boolean,
  except: readonly Id[] = [],
  shown: 'written' | 'read' = 'written',
): WordPlace[] {
  const wanted = lettersOf(form);
  const left = new Set(except);
  const { items } = stream;
  const text = (from: number, to: number) =>
    items
      .slice(Math.max(0, from), to)
      .flatMap((item) => {
        if (isToken(item)) return [shown === 'read' ? (item.norm ?? item.form) : item.form];
        return isObj(item) && item.type === 'gap' ? ['[…]'] : [];
      })
      .join(' ');
  const out: WordPlace[] = [];
  // The page and the line of each word, counted along with the words.
  let at = 0;
  let view: string = UNPLACED;
  let line = 1;
  let lineStart = 0;
  for (const word of words(stream)) {
    for (; at < word.index; at++) {
      const item = items[at]!;
      if (!isBreak(item)) continue;
      if (item.type === 'page') view = item.pageId ?? view;
      line = item.type === 'page' ? 1 : line + 1;
      lineStart = at + 1;
    }
    if (word.tokens.some((t) => left.has(t.id))) continue;
    if (unassignedWord(word.tokens) === unassign || lettersOf(word.form) !== wanted) continue;
    const last = items.indexOf(word.tokens.at(-1)!, word.index);
    let end = last + 1;
    while (end < items.length && !isBreak(items[end])) end++;
    // An unassigned word that opens a verse stands before the word its number belongs to.
    let place = word.index;
    while (place < end && isUnassigned(items[place])) place++;
    out.push({
      tokenIds: word.tokens.map((t) => t.id),
      before: text(lineStart, word.index),
      word: shown === 'read' ? word.norm : word.form,
      after: text(last + 1, end),
      segmentId: segmentAt(stream, place < end ? place : word.index)?.segmentId ?? null,
      view,
      line,
    });
  }
  return out;
}
