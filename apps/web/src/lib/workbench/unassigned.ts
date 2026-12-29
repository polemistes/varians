/**
 * Unassigning words in the workbench: words that belong to no segment while
 * the one around them runs on, such as the names of speakers, and giving them
 * back to it. Pure.
 */

import {
  isBreak,
  isObj,
  isToken,
  isUnassigned,
  segmentAt,
  words,
  type Id,
  type Item,
  type Op,
  type Stream,
  type Word,
} from '@varians/core';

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
