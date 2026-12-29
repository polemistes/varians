/**
 * What was typed last, and the word it was typed into. The space between two
 * words is a few pixels wide, and a click meant for it often puts the caret
 * at the end of the word beside it, or before its last letter: the name of a
 * speaker typed there runs together with the word. Whoever unassigns what was
 * just typed means the name, so it is taken out of the word again, which is
 * then the word it was.
 */

import { StateField, type Transaction } from '@codemirror/state';
import { isBreak, isToken, type Id, type Item, type Op, type Token } from '@varians/core';
import { OBJECT_CHAR, spanOf, tokenText } from './bridge.ts';
import type { Model } from './model.ts';
import { tokenSpanAt } from './selection.ts';
import { modelField } from './state.ts';
import { endingStops } from './unicode.ts';

export interface Typed {
  /** Where it stands in the text; the caret is at its end. */
  from: number;
  to: number;
  /**
   * The word the caret stood in or beside, as it was before, and how many
   * characters of the text shown stood before the caret; null where it stood
   * between words, and where letters were deleted there before others were
   * typed, which is a correction of the word.
   */
  into: { word: Token; at: number } | null;
}

/** The one replacement a transaction makes; null when it makes several. */
function onlyChange(tr: Transaction): { from: number; to: number; insert: string } | null {
  const found: { from: number; to: number; insert: string }[] = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) =>
    found.push({ from, to, insert: inserted.toString() }),
  );
  return found.length === 1 ? found[0]! : null;
}

function wordAt(model: Model, pos: number): Typed['into'] {
  if (model.misaligned) return null;
  const span = tokenSpanAt(model.ledger, pos);
  const word = span && model.byId.get(span.id);
  return span && isToken(word) ? { word, at: pos - span.from } : null;
}

function typedAfter(value: Typed | null, tr: Transaction): Typed | null {
  const { main } = tr.newSelection;
  if (!tr.docChanged) return value && main.empty && main.head === value.to ? value : null;
  const change = onlyChange(tr);
  const typing = tr.isUserEvent('input.type') || tr.isUserEvent('input.paste');
  if (!change || !(typing || tr.isUserEvent('delete')) || !main.empty) return null;
  const added = change.insert.length - (change.to - change.from);
  // More of the same, or some of it taken back.
  if (value && change.from >= value.from && change.to <= value.to)
    return main.head === value.to + added ? { ...value, to: value.to + added } : null;
  if (!typing) return { from: main.head, to: main.head, into: null };
  if (change.insert.includes('\n') || change.insert.includes(OBJECT_CHAR)) return null;
  return {
    from: change.from,
    to: change.from + change.insert.length,
    // Letters typed over others are a correction of the word.
    into:
      change.from === change.to ? wordAt(tr.startState.field(modelField).model, change.from) : null,
  };
}

/** What was typed since the caret came where it is; null after anything else was done. */
export const typedField = StateField.define<Typed | null>({
  create: () => null,
  update: typedAfter,
});

/**
 * Whether what was typed runs together with the word it was typed at. A single
 * letter within the word mends it: a name that lacked one, as often as not. At
 * the end of the word what was typed may as well go on with it, as when the
 * end of a word is added and one types on: it does not where it is one word
 * that a space ends, or where the word had ended in punctuation.
 */
function runsTogether(text: string, names: string[], word: string, at: number): boolean {
  if (at > 0 && at < word.length) return !/^\p{L}\p{M}*$/u.test(text);
  if (at === 0) return !/\s$/u.test(text);
  if (/^\s/u.test(text)) return false;
  return (names.length === 1 && /\s$/u.test(text)) || endingStops(word) !== '';
}

/** The fields that make a word what it was. */
function asItWas(now: Token, word: Token): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const [is, was] = [now, word] as unknown as Record<string, unknown>[];
  for (const key of new Set([...Object.keys(is!), ...Object.keys(was!)]))
    if (key !== 'kind' && key !== 'id' && is![key] !== was![key]) fields[key] = was![key] ?? null;
  return fields;
}

export interface Lifted {
  /** The word unassigned: the last that was typed. */
  id: Id;
  ops: Op[];
  change: { from: number; to: number; insert: string };
  caret: number;
}

/**
 * What was typed into a word of the text as words of their own beside it, on
 * the side where the caret was nearer to its edge, the last of them
 * unassigned; and the word as it was, with its forms, its features, its boxes
 * and the segment that begins with it. Null where what was typed is no part
 * of a word of the text.
 */
export function liftTyped(model: Model, doc: string, typed: Typed, ids: () => Id): Lifted | null {
  const { into, from, to } = typed;
  if (!into || into.word.unassigned || model.misaligned) return null;
  const { word, at } = into;
  const text = doc.slice(from, to);
  const names = text.split(/\s+/u).filter((name) => name !== '');
  const shown = tokenText(word, model.form);
  if (names.length === 0 || !runsTogether(text, names, shown, at)) return null;

  // The word and what was typed, as they stand now: in one piece or in several.
  const start = from - at;
  const end = to + shown.length - at;
  if (doc.slice(start, from) !== shown.slice(0, at) || doc.slice(to, end) !== shown.slice(at))
    return null;
  const pieces = model.ledger.spans.filter((s) => s.from < end && s.to > start);
  const now = model.byId.get(word.id);
  if (!isToken(now) || !spanOf(model.ledger, word.id)) return null;
  if (!pieces.some((s) => s.id === word.id)) return null;
  if (pieces.some((s) => s.kind !== 'token' || s.from < start || s.to > end)) return null;

  const { items } = model.view.stream;
  const first = items.findIndex((item) => item.id === pieces[0]!.id);
  const joins = (item: Item | undefined) => isToken(item) && item.joinNext === true;
  // Never between two parts of a divided word.
  const goesOn = joins(items.slice(0, first).findLast((item) => !isBreak(item)));
  if (goesOn && word.joinNext) return null;
  const before = word.joinNext || (!goesOn && at * 2 <= shown.length);

  const lang =
    word.lang ??
    items.slice(0, first).findLast((item): item is Token => isToken(item) && !!item.lang)?.lang;
  const made = names.map(
    (form, k): Token => ({
      kind: 'token',
      id: ids(),
      ...(lang === undefined ? {} : { lang }),
      form,
      ...(k === names.length - 1 ? { unassigned: true } : {}),
      // Put in before the first word of a segment, they are in that segment.
      ...(k === 0 && before && word.segment ? { segment: word.segment } : {}),
    }),
  );
  const fields = asItWas(now, before && word.segment ? { ...word, segment: undefined } : word);
  const others = pieces.flatMap((s) => (s.id === word.id ? [] : [s.id]));
  const ops: Op[] = [
    ...(others.length ? [{ t: 'delete' as const, ids: others }] : []),
    ...(Object.keys(fields).length ? [{ t: 'set' as const, id: word.id, fields }] : []),
    {
      t: 'insert',
      after: before ? (items[first - 1]?.id ?? null) : word.id,
      items: made,
    },
  ];
  const typedWords = names.join(' ');
  // After the words typed stands a space, so that one goes on with another word.
  const space = before || doc[end] !== ' ' ? ' ' : '';
  return {
    id: made.at(-1)!.id,
    ops,
    change: {
      from: start,
      to: end,
      insert: before ? `${typedWords}${space}${shown}` : `${shown} ${typedWords}${space}`,
    },
    caret: start + (before ? 0 : shown.length + 1) + typedWords.length + 1,
  };
}
