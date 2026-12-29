/**
 * A correction as whole words: what was first written, what it was corrected
 * to, the hand and the stage. In the text it is two runs of words, the one
 * deleted and the other added, tied together (`correctionPairs`); with one of
 * the two left empty it is a plain addition or deletion. Pure: what the words
 * selected carry, and the operations on the whole stream that make it so.
 */

import {
  correctionPairs,
  correctionSide,
  isBreak,
  isToken,
  sideTokens,
  wholeTokenMark,
  type CorrectionSide,
  type Id,
  type Mark,
  type Op,
  type Stream,
  type Token,
} from '@varians/core';
import { tokenText, type Form } from './bridge.ts';
import { isCorrection, type CorrectionAttrs, type MarkAttrs } from './marks.ts';
import { endingStops } from './unicode.ts';

/** A correction as the window gives it. */
export interface CorrectionWords extends CorrectionAttrs {
  /** What was first written; empty where the words were added. */
  first: string;
  /** What it was corrected to; empty where the words were deleted. */
  second: string;
  /** Where the words added stand, a value of TEI's `place`; absent where it is not stated. */
  place?: string;
}

/** What the words selected carry, for the window to begin with. */
export interface CorrectedWords extends CorrectionWords {
  /** The words selected, where they carry no correction of whole words; both fields then begin with them. */
  plain: Token[];
  deleted: Token[];
  added: Token[];
  /** Letters within the words are marked deleted or added, and can be given a hand while the words stay as they are. */
  letters: boolean;
}

/** Words as they are read, the parts of a divided one together. */
function wordsOf(tokens: readonly Token[]): Token[][] {
  const out: Token[][] = [];
  tokens.forEach((token, i) => {
    if (i > 0 && tokens[i - 1]!.joinNext) out.at(-1)!.push(token);
    else out.push([token]);
  });
  return out;
}

const shownAs = (parts: readonly Token[], form: Form): string =>
  parts.map((part) => tokenText(part, form)).join('');

const bare = (word: string): string => word.slice(0, word.length - endingStops(word).length);

/** Words as a field of the window has them: in the form shown, without the punctuation after the last. */
export function fieldText(tokens: readonly Token[], form: Form): string {
  return fieldWords(
    bare(
      wordsOf(tokens)
        .map((parts) => shownAs(parts, form))
        .join(' '),
    ),
  );
}

/** Where the words or letters a mark says were added stand, where it says so. */
export function placeOf(mark: Mark): string | undefined {
  const place = mark.kind === 'add' ? mark.attrs?.place : undefined;
  return typeof place === 'string' && place !== '' ? place : undefined;
}

/** The hand and stage that the deletions and additions of some tokens carry, and the place of what was added; of each the first that is there. */
function attrsOf(tokens: readonly Token[]): CorrectionAttrs & { place?: string } {
  const marks = tokens.flatMap((token) => (token.marks ?? []).filter(isCorrection));
  const hand = marks.map((m) => m.attrs?.hand).find((h) => typeof h === 'string' && h !== '');
  const seq = marks.map((m) => m.attrs?.seq).find((s) => typeof s === 'number');
  const place = marks.map(placeOf).find((p) => p !== undefined);
  return {
    ...(typeof hand === 'string' ? { hand } : {}),
    ...(typeof seq === 'number' ? { seq } : {}),
    ...(place !== undefined ? { place } : {}),
  };
}

/** The correction the selected tokens (whole words) belong to, or the words themselves for one to be made; null without words. */
export function correctionOf(
  stream: Stream,
  form: Form,
  selected: readonly Id[],
): CorrectedWords | null {
  const wanted = new Set(selected);
  const tokens = stream.items.filter((i): i is Token => isToken(i) && wanted.has(i.id));
  if (tokens.length === 0) return null;
  const pair = correctionPairs(stream.items).find(({ from, to }) =>
    stream.items.slice(from, to).some((item) => wanted.has(item.id)),
  );
  const side = (kind: CorrectionSide): Token[] => {
    if (pair) return sideTokens(stream.items, pair, kind);
    const other = kind === 'del' ? 'add' : 'del';
    return tokens.every((t) => wholeTokenMark(t, kind) && !wholeTokenMark(t, other)) ? tokens : [];
  };
  const [deleted, added] = [side('del'), side('add')];
  const plain = deleted.length + added.length > 0 ? [] : tokens;
  const words = [...plain, ...deleted, ...added];
  return {
    plain,
    deleted,
    added,
    first: fieldText(plain.length ? plain : deleted, form),
    second: fieldText(plain.length ? plain : added, form),
    letters: plain.some((token) => (token.marks ?? []).some(isCorrection)),
    ...attrsOf(words),
  };
}

/** A field's words, with single spaces. */
export function fieldWords(text: string): string {
  return text.trim().replace(/\s+/gu, ' ').normalize('NFC');
}

/**
 * A token's mark for one side of a correction, with the hand, stage and place
 * given and whatever else it said before (a way of deleting); `written` is the
 * form it will have. The place is of the words added, and one that the window
 * did not change stays on each of them what it was: an import can give several.
 */
function sideMark(
  token: Token,
  written: string,
  kind: CorrectionSide,
  { hand, seq, place }: CorrectionWords,
  placeBefore: string | undefined,
  tied: boolean,
): Mark {
  const old = (token.marks ?? []).find((m) => m.kind === kind && wholeTokenMark(token, kind));
  const attrs: MarkAttrs = { ...(old?.attrs ?? {}) };
  if (kind === 'add' && !(old && place === placeBefore)) {
    delete attrs.place;
    if (place) attrs.place = place;
  }
  delete attrs.hand;
  delete attrs.seq;
  if (hand) attrs.hand = hand;
  if (seq !== undefined) attrs.seq = seq;
  const mark: Mark = { kind };
  if (Object.keys(attrs).length) mark.attrs = attrs;
  // Punctuation after a word that is only deleted or added is not said to be so.
  const letters = Array.from(bare(written)).length;
  if (!tied && letters > 0 && letters < Array.from(written).length)
    Object.assign(mark, { from: 0, to: letters });
  return mark;
}

export interface CorrectionEdit {
  ops: Op[];
  /** The words put in, which stand where those of the correction stand on the image. */
  made: Id[];
  /** The last word of the correction. */
  last: Id;
}

/**
 * The operations that make the correction: on the words selected, which are
 * then what the one field has and stay the words they were, with the other's
 * put in beside them; or on the correction they carry already.
 */
export function correctionOps(
  stream: Stream,
  form: Form,
  found: CorrectedWords,
  given: CorrectionWords,
  ids: () => Id,
): CorrectionEdit {
  const first = fieldWords(given.first);
  const second = fieldWords(given.second);
  const tied = first !== '' && second !== '';
  // Of two words made of one, that which has its letters stays the word it was; else the one after the correction.
  const keepsFirst = tied ? first === found.first && second !== found.second : second === '';
  const now = {
    del: found.plain.length && keepsFirst ? found.plain : found.deleted,
    add: found.plain.length && !keepsFirst ? found.plain : found.added,
  };
  const source = [...now.del, ...now.add][0]!;
  // The punctuation stays with the word that stands after the correction.
  const stops = endingStops(tokenText((now.add.at(-1) ?? now.del.at(-1))!, form));
  const withStops = (text: string, has: boolean): string[] => {
    const words = text.split(' ').filter(Boolean);
    const last = words.at(-1);
    if (has && last !== undefined && endingStops(last) === '')
      words[words.length - 1] = last + stops;
    return words;
  };
  const wanted = { del: withStops(first, second === ''), add: withStops(second, true) };

  /** What is set on each token that stays, by its id. */
  const set = new Map<Id, Record<string, unknown>>();
  const after: { at: Id | null; items: Token[] }[] = [];
  const gone: Token[] = [];
  /** The words of the correction that a segment begins with. */
  const begins = new Set([...now.del, ...now.add].filter((t) => t.segment).map((t) => t.id));
  const place = (token: Token) => stream.items.findIndex((item) => item.id === token.id);
  const made: Token[] = [];
  const kept: Record<CorrectionSide, Token[]> = { del: [], add: [] };

  for (const kind of ['del', 'add'] as const) {
    const words = wordsOf(now[kind]);
    words.forEach((parts, i) => {
      const word = wanted[kind][i];
      const shown = shownAs(parts, form);
      if (word === undefined) return void gone.push(...parts);
      let staying = parts;
      if (word !== shown) {
        const fields: Record<string, unknown> = {};
        const target = bare(word) === bare(shown) ? parts.at(-1)! : parts[0]!;
        if (bare(word) === bare(shown)) {
          // The same letters: its punctuation goes, or comes, in both forms.
          fields.form = bare(target.form) + endingStops(word);
          if (target.norm !== undefined) fields.norm = bare(target.norm) + endingStops(word);
        } else {
          Object.assign(fields, retold(target, form, word));
          if (parts.length > 1) fields.joinNext = null;
          gone.push(...parts.slice(1));
          staying = [target];
        }
        set.set(target.id, fields);
      }
      kept[kind].push(...staying);
    });
    const fresh = wanted[kind].slice(words.length).map(
      (word): Token => ({
        kind: 'token',
        id: ids(),
        ...(source.lang !== undefined ? { lang: source.lang } : {}),
        form: word,
        ...(source.unassigned ? { unassigned: true } : {}),
      }),
    );
    if (fresh.length === 0) continue;
    made.push(...fresh);
    kept[kind].push(...fresh);
    // After the words of its side, or what was added after what was deleted; else, what was deleted, before what was added.
    const beside = now[kind].at(-1) ?? (kind === 'add' ? now.del.at(-1) : undefined);
    const head = beside ? undefined : now.add[0]!;
    const at = beside ? beside.id : (stream.items[place(head!) - 1]?.id ?? null);
    after.push({ at, items: fresh });
    // The segment that began with the word after them begins with them.
    if (head?.segment) {
      fresh[0]!.segment = head.segment;
      begins.delete(head.id);
      if (!gone.includes(head)) set.set(head.id, { ...set.get(head.id), segment: null });
    }
  }

  for (const kind of ['del', 'add'] as const)
    for (const token of kept[kind]) {
      const changed = set.get(token.id);
      const written = typeof changed?.form === 'string' ? changed.form : token.form;
      // Of a form that is another, what was said of its letters is no longer of them.
      const others = (token.marks ?? []).filter(
        (m) =>
          m.kind !== 'subst' &&
          !isCorrection(m) &&
          (bare(written) === bare(token.form) || m.from === undefined),
      );
      const marks = [
        ...others,
        ...(tied ? [{ kind: 'subst' }] : []),
        sideMark(token, written, kind, given, found.place, tied),
      ];
      if (made.includes(token)) token.marks = marks;
      else if (JSON.stringify(marks) !== JSON.stringify(token.marks ?? []))
        set.set(token.id, { ...changed, marks });
    }

  // A segment that began with a word that goes begins with the next that stays, if none begins there.
  for (const token of gone) {
    if (!begins.has(token.id)) continue;
    const next = stream.items
      .slice(place(token) + 1)
      .find((item) => !isBreak(item) && !gone.some((other) => other.id === item.id));
    if (next && !isBreak(next) && !next.segment && !set.get(next.id)?.segment)
      set.set(next.id, { ...set.get(next.id), segment: token.segment });
  }

  const ops: Op[] = [];
  for (const [id, fields] of set) ops.push({ t: 'set', id, fields });
  for (const { at, items } of after) ops.push({ t: 'insert', after: at, items });
  if (gone.length) ops.push({ t: 'delete', ids: gone.map((token) => token.id) });
  // The two sides stand as they stood, or what was deleted before what was added.
  const addedFirst = now.add.length && now.del.length && place(now.add[0]!) < place(now.del[0]!);
  const order = addedFirst ? [...kept.add, ...kept.del] : [...kept.del, ...kept.add];
  return { ops, made: made.map((token) => token.id), last: order.at(-1)!.id };
}

/** The fields of a word whose text in the form shown is another. */
function retold(token: Token, form: Form, word: string): Record<string, unknown> {
  if (form === 'read')
    return {
      norm: word === token.form ? null : word,
      ...(token.unchecked ? { unchecked: null } : {}),
    };
  if (token.norm === undefined) return { form: word };
  return token.norm === word
    ? { form: word, norm: null, unchecked: null }
    : { form: word, unchecked: true };
}
