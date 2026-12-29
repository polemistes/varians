/**
 * The bridge between a token stream and a CodeMirror document.
 *
 * The editor shows plain text: tokens separated by spaces, breaks as
 * newlines, objects as a placeholder character. A ledger records which
 * range of the text each item occupies. When the text changes, the ledger
 * is mapped through the change set and the changed lines are read back into
 * items, each word keeping the id of the token whose text it grew out of.
 * The result is a small list of operations on the stream, never a rewrite.
 */

import { ChangeSet, Text } from '@codemirror/state';
import {
  applyOps,
  divideReading,
  isToken,
  newId,
  readForm,
  readingOf,
  readingsOfParts,
  wordAround,
  type Break,
  type Id,
  type Item,
  type Mark,
  type Obj,
  type Op,
  type SegmentStart,
  type Stream,
  type Token,
} from '@varians/core';

export type Form = 'written' | 'read';

export interface Span {
  from: number;
  to: number;
  id: Id;
  kind: Item['kind'];
}

export interface Ledger {
  text: string;
  spans: Span[];
}

/** Stands in the text for an object item (a gap, a figure); rendered as a widget. */
export const OBJECT_CHAR = '￼';

/** The text a token shows in a form. */
export function tokenText(token: Token, form: Form): string {
  return form === 'read' ? readForm(token) : token.form;
}

/** Render a stream to text and the ledger of where each item stands. */
export function render(stream: Stream, form: Form): Ledger {
  let text = '';
  const spans: Span[] = [];
  let atLineStart = true;
  for (const item of stream.items) {
    if (item.kind === 'break') {
      spans.push({ from: text.length, to: text.length + 1, id: item.id, kind: 'break' });
      text += '\n';
      atLineStart = true;
      continue;
    }
    if (!atLineStart) text += ' ';
    const shown = item.kind === 'token' ? tokenText(item, form) : OBJECT_CHAR;
    spans.push({ from: text.length, to: text.length + shown.length, id: item.id, kind: item.kind });
    text += shown;
    atLineStart = false;
  }
  return { text, spans };
}

export function spanOf(ledger: Ledger, id: Id): Span | undefined {
  return ledger.spans.find((s) => s.id === id);
}

/** The item whose span contains the position, or that the position touches at its end. */
export function spanAt(ledger: Ledger, pos: number): Span | undefined {
  let best: Span | undefined;
  for (const span of ledger.spans) {
    if (span.from > pos) break;
    if (pos >= span.from && pos <= span.to) best = span;
  }
  return best;
}

/** Spans of tokens and objects overlapping a range (a collapsed range touches). */
export function spansIn(ledger: Ledger, from: number, to: number): Span[] {
  return ledger.spans.filter(
    (s) =>
      s.kind !== 'break' &&
      (from === to ? s.from <= from && s.to >= from : s.from < to && s.to > from),
  );
}

export interface ReconcileOptions {
  ids?: () => Id;
  /**
   * The words have two forms, of which `form` is the one shown: what is
   * typed in a word changes that one alone, and what adds a word, takes one
   * away, divides one or puts two together does so in both. Absent where the
   * text has one form only; the read form shown is always one of two.
   */
  twoForms?: boolean;
  /** Words still being typed: their letters go into both forms. */
  fresh?: ReadonlySet<Id>;
  /** Whether a written form changed under an existing read form needs the editor's check. */
  needsCheck?: (token: Token, newForm: string) => boolean;
  /**
   * The languages of the nearest words outside the stream given (a page shown
   * alone), before and after it: a new word with no neighbour in the stream
   * that has a language takes these.
   */
  outside?: { before?: string; after?: string };
}

export interface Reconciled {
  ops: Op[];
  stream: Stream;
  ledger: Ledger;
  /**
   * The start of a segment whose first words went with all that followed them
   * in the stream given (a page shown alone): it belongs to what comes after it.
   */
  beyond?: SegmentStart;
  /**
   * A part of a divided word that goes on after the stream given has a read
   * form of its own now: the next part needs one too, or this one would be
   * taken for the whole word's.
   */
  readBeyond?: true;
  /** The words this change put into the text, or in the place of others: what is typed on in them goes into both forms. */
  fresh: Id[];
}

interface Slot {
  from: number;
  to: number;
  kind: 'token' | 'object' | 'break';
  text: string;
}

/** Read the words, objects and newlines of a text range as slots. */
function slotsOf(doc: Text, from: number, to: number): Slot[] {
  const slots: Slot[] = [];
  const text = doc.sliceString(from, to);
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '\n') {
      slots.push({ from: from + i, to: from + i + 1, kind: 'break', text: '\n' });
      i++;
      continue;
    }
    if (ch === OBJECT_CHAR) {
      slots.push({ from: from + i, to: from + i + 1, kind: 'object', text: ch });
      i++;
      continue;
    }
    if (/\s/u.test(ch)) {
      i++;
      continue;
    }
    let j = i;
    while (j < text.length && !/\s/u.test(text[j]!) && text[j] !== OBJECT_CHAR) j++;
    slots.push({ from: from + i, to: from + j, kind: 'token', text: text.slice(i, j) });
    i = j;
  }
  return slots;
}

interface MappedSpan {
  span: Span;
  from: number;
  to: number;
}

/**
 * Apply a CodeMirror change set to a stream rendered as `ledger`, returning
 * the operations, the new stream and the new ledger.
 */
export function reconcile(
  stream: Stream,
  ledger: Ledger,
  changes: ChangeSet,
  form: Form,
  options: ReconcileOptions = {},
): Reconciled {
  const ids = options.ids ?? newId;
  const needsCheck = options.needsCheck ?? ((token: Token) => token.norm !== undefined);
  if (changes.empty) return { ops: [], stream, ledger, fresh: [] };
  const twoForms = options.twoForms ?? form === 'read';
  const fresh: Id[] = [];
  const oldDoc = Text.of(ledger.text.split('\n'));
  const newDoc = changes.apply(oldDoc);
  const inverted = changes.invert(oldDoc);

  // The changed range in the new document, widened to whole lines.
  let changedFrom = Infinity;
  let changedTo = -Infinity;
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    changedFrom = Math.min(changedFrom, fromB);
    changedTo = Math.max(changedTo, toB);
  });
  const rangeFrom = Math.min(newDoc.lineAt(Math.min(changedFrom, newDoc.length)).from, changedFrom);
  const rangeTo = Math.max(newDoc.lineAt(Math.min(changedTo, newDoc.length)).to, changedTo);

  // Old items whose span overlaps the range in old coordinates, in order.
  const oldFrom = inverted.mapPos(rangeFrom, -1);
  const oldTo = inverted.mapPos(rangeTo, 1);
  const affected = ledger.spans.filter((s) => s.from < oldTo && s.to > oldFrom);
  const byId = new Map(stream.items.map((item) => [item.id, item] as const));
  const mapped: MappedSpan[] = affected.map((span) => ({
    span,
    from: changes.mapPos(span.from, -1),
    to: changes.mapPos(span.to, 1),
  }));

  const slots = slotsOf(newDoc, rangeFrom, rangeTo);
  const taken = new Set<Id>();
  const newItems: Item[] = [];
  /** Where each new item begins in the new text. */
  const beginsAt: number[] = [];
  const setOps: Op[] = [];
  const push = (item: Item, slot: Slot) => {
    newItems.push(item);
    beginsAt.push(slot.from);
  };

  // The words the change did not touch are themselves; between them, words that kept their text pair up,
  // in order, and the rest pair by position.
  const shownText = (span: Span): string => {
    const item = byId.get(span.id)!;
    return item.kind === 'token' ? tokenText(item, form) : OBJECT_CHAR;
  };
  const oldWords = mapped.filter((m) => m.span.kind !== 'break');
  const wordSlots = slots.filter((s) => s.kind !== 'break');
  const paired = new Map<Slot, MappedSpan>();
  const pair = (o: number, s: number) => {
    paired.set(wordSlots[s]!, oldWords[o]!);
    taken.add(oldWords[o]!.span.id);
  };
  const pairBetween = (fromO: number, toO: number, fromS: number, toS: number) => {
    for (const [o, s] of lcsPairs(
      oldWords.slice(fromO, toO).map((m) => shownText(m.span)),
      wordSlots.slice(fromS, toS).map((s) => s.text),
    ))
      pair(fromO + o, fromS + s);
  };
  let nextOld = 0;
  let nextSlot = 0;
  oldWords.forEach((m, o) => {
    const s = wordSlots.findIndex((slot, k) => k >= nextSlot && slot.from === m.from);
    if (s < 0 || wordSlots[s]!.to !== m.to || wordSlots[s]!.text !== shownText(m.span)) return;
    pairBetween(nextOld, o, nextSlot, s);
    pair(o, s);
    nextOld = o + 1;
    nextSlot = s + 1;
  });
  pairBetween(nextOld, oldWords.length, nextSlot, wordSlots.length);
  const others = twoForms
    ? otherForms(stream, oldWords, wordSlots, paired, form, options.fresh ?? new Set())
    : null;
  let readBeyond: true | undefined;
  /** What other parts of a divided word are given, that stand on lines the change did not touch. */
  const partOps: Op[] = [];

  for (const slot of slots) {
    const candidates = paired.has(slot)
      ? [paired.get(slot)!, ...overlapping(mapped, slot, taken)]
      : slot.kind === 'break'
        ? mapped.filter(
            (m) => !taken.has(m.span.id) && m.span.kind === 'break' && m.from === slot.from,
          )
        : overlapping(mapped, slot, taken);
    const match = candidates[0];
    if (match) {
      taken.add(match.span.id);
      const old = byId.get(match.span.id)!;
      if (slot.kind === 'break' || old.kind === 'break') {
        push(old, slot);
        continue;
      }
      let item: Item = old;
      if (old.kind === 'token') {
        const other = others?.get(slot);
        const updated = other
          ? updateBoth(old, slot.text, form, match, changes, other)
          : updateToken(old, slot.text, form, match, changes, needsCheck);
        let token = updated.token;
        if (updated.changed) setOps.push({ t: 'set', id: old.id, fields: updated.fields });
        if (other?.t === 'typed') fresh.push(old.id);
        if (other?.t === 'apart' && updated.changed)
          for (const [id, norm] of other.parts)
            if (id !== old.id && (byId.get(id) as Token).norm !== norm)
              partOps.push({ t: 'set', id, fields: { norm } });
        // The word goes on beyond the items given, and its first part has a read form now that was the whole's.
        if (old.norm === undefined && token.norm !== undefined && goesOn(stream, old))
          readBeyond = true;
        // Parts swallowed by this word (a word divided across lines put together again):
        // the word now continues, or not, where its last part did.
        const parts = candidates
          .slice(1)
          .map((other) => byId.get(other.span.id))
          .filter((part): part is Token => part?.kind === 'token');
        const last = parts[parts.length - 1];
        if (last && (token.joinNext === true) !== (last.joinNext === true)) {
          token = { ...token };
          if (last.joinNext) token.joinNext = true;
          else delete token.joinNext;
          setOps.push(setJoin(token, last.joinNext === true));
        }
        // An unassigned word run together with one of the text is a word of the text.
        if (token.unassigned && parts.some((part) => !part.unassigned)) {
          token = { ...token };
          delete token.unassigned;
          setOps.push({ t: 'set', id: token.id, fields: { unassigned: null } });
        }
        item = token;
      }
      push(item, slot);
      continue;
    }
    if (slot.kind === 'break') {
      push({ kind: 'break', id: ids(), type: 'line' } satisfies Break, slot);
      continue;
    }
    if (slot.kind === 'object') continue; // a placeholder with no object behind it is dropped
    const made: Token = { kind: 'token', id: ids(), form: slot.text };
    const other = others?.get(slot);
    if (other?.t === 'told') Object.assign(made, bothForms(slot.text, other, form));
    else fresh.push(made.id);
    push(made, slot);
  }

  // Old items no slot took are removed. The start of a segment goes with its item to the item that comes
  // next, in the changed lines or after them, and never to one before it. Where that item begins a segment
  // itself, nothing is left of the one whose start was removed, and it is gone; of several starts removed
  // before one item, the last is the segment that item is in.
  const oldIds = affected.map((m) => m.id);
  const removed = new Set(oldIds.filter((id) => !taken.has(id)));
  const after = () => {
    const last = stream.items.findIndex((item) => item.id === oldIds[oldIds.length - 1]);
    return stream.items.slice(last + 1).find((item) => item.kind !== 'break');
  };
  /** The start each item gets that has none. */
  const givenStart = new Map<Id, SegmentStart>();
  let beyond: SegmentStart | undefined;
  for (const { span, to } of mapped) {
    const gone = removed.has(span.id) ? byId.get(span.id) : undefined;
    if (!gone || gone.kind === 'break' || !gone.segment) continue;
    // Its place is where it stood, or the end of what was put in its place.
    const next = newItems.find((item, k) => item.kind !== 'break' && beginsAt[k]! >= to) ?? after();
    if (!next) beyond = gone.segment;
    else if (!(next as Token | Obj).segment) givenStart.set(next.id, gone.segment);
  }
  newItems.forEach((item, k) => {
    const segment = givenStart.get(item.id);
    if (segment) newItems[k] = { ...item, segment } as Item;
  });
  // What is put in directly before the first item of a segment takes over the beginning of the segment.
  const gaveStart = new Set<Id>();
  const cameFrom = new Map(mapped.map((m) => [m.span.id, m.from] as const));
  newItems.forEach((item, k) => {
    const from = cameFrom.get(item.id);
    if (item.kind === 'break' || !item.segment || from === undefined) return;
    let first = k;
    while (
      first > 0 &&
      newItems[first - 1]!.kind !== 'break' &&
      !byId.has(newItems[first - 1]!.id) &&
      beginsAt[first - 1]! >= from
    )
      first--;
    if (first === k) return;
    const { segment, ...rest } = item;
    newItems[first] = { ...newItems[first]!, segment } as Item;
    newItems[k] = rest as Item;
    givenStart.delete(item.id);
    gaveStart.add(item.id);
  });

  giveLanguages(ledger, oldFrom, oldTo, newItems, byId, options);
  const ops = structuralOps(stream, oldIds, newItems, byId);
  for (const op of setOps) if (op.t === 'set' && newItems.some((n) => n.id === op.id)) ops.push(op);
  for (const op of partOps) if (op.t === 'set' && !removed.has(op.id)) ops.push(op);
  for (const [id, segment] of givenStart)
    if (byId.has(id)) ops.push({ t: 'set', id, fields: { segment } });
  for (const id of gaveStart) ops.push({ t: 'set', id, fields: { segment: null } });
  const applied = applyOps(stream, ops);
  return {
    ops,
    stream: applied.stream,
    ledger: render(applied.stream, form),
    ...(beyond ? { beyond } : {}),
    ...(readBeyond ? { readBeyond } : {}),
    fresh,
  };
}

/** Whether a divided word is the last of the items and has its next part after them. */
function goesOn(stream: Stream, token: Token): boolean {
  return wordAround(stream, token.id).at(-1)!.joinNext === true;
}

/**
 * What becomes of the form of a word that is not shown, where the one shown
 * has been changed:
 * - `apart`: it stays what it is. `parts` are the read forms that the parts
 *   of a divided word have then, each its own; `whole` where the word has one
 *   read form that does not divide as it does, and keeps it;
 * - `typed`: the word is new, or stands in the place of others, or is still
 *   being typed: it is the same in both forms;
 * - `told`: the letters are the same and the words are divided otherwise,
 *   and the other form is divided so too. `sure` is false where its letters
 *   do not correspond, so that it had to be left whole with the first part.
 */
type Other =
  | { t: 'apart'; parts: [Id, string][]; whole: boolean }
  | { t: 'typed' }
  | { t: 'told'; text: string; sure: boolean };

/**
 * The other form of each word the change touched, by its place. Between the
 * words left as they were, the words there were and the words there are now
 * are compared: the same letters mean that words were divided or put
 * together; as many words as before, that each was changed; and any other
 * number, that words were taken away and others put in their place.
 */
function otherForms(
  stream: Stream,
  oldWords: readonly MappedSpan[],
  wordSlots: readonly Slot[],
  paired: ReadonlyMap<Slot, MappedSpan>,
  form: Form,
  fresh: ReadonlySet<Id>,
): Map<Slot, Other> {
  const out = new Map<Slot, Other>();
  const byId = new Map(stream.items.map((item) => [item.id, item] as const));
  const settle = (olds: Token[], news: Slot[]) => {
    if (olds.length === 0 || news.length === 0) return;
    const letters = olds.map((token) => tokenText(token, form)).join('');
    if (olds.length !== news.length && letters === news.map((slot) => slot.text).join('')) {
      const told = dividedAnew(olds, news, form);
      news.forEach((slot, k) => out.set(slot, told[k]!));
    } else
      news.forEach((slot, k) => {
        const token = olds[k];
        out.set(
          slot,
          olds.length !== news.length || !token || fresh.has(token.id)
            ? { t: 'typed' }
            : { t: 'apart', ...partsKept(stream, token, form) },
        );
      });
  };
  let o = 0;
  let olds: Token[] = [];
  let news: Slot[] = [];
  const take = (upTo: MappedSpan | undefined) => {
    for (; o < oldWords.length && oldWords[o] !== upTo; o++) {
      const item = byId.get(oldWords[o]!.span.id);
      if (isToken(item)) olds.push(item);
    }
  };
  for (const slot of wordSlots) {
    const pair = paired.get(slot);
    if (!pair) {
      if (slot.kind === 'token') news.push(slot);
      continue;
    }
    take(pair);
    o++;
    settle(olds, news);
    [olds, news] = [[], []];
  }
  take(undefined);
  settle(olds, news);
  return out;
}

/**
 * The read forms the parts of a divided word are given when the letters of
 * one are changed, so that each keeps what it read as. Where the read form
 * is the one shown and its first part has one for the whole word, that is
 * what is changed, and the other parts are given none.
 */
function partsKept(
  stream: Stream,
  token: Token,
  form: Form,
): { parts: [Id, string][]; whole: boolean } {
  const parts = wordAround(stream, token.id);
  if (parts.length < 2) return { parts: [], whole: false };
  const ofWhole = parts[0]!.norm !== undefined && parts.slice(1).every((p) => p.norm === undefined);
  const readings = form === 'read' && ofWhole ? null : readingsOfParts(parts);
  if (!readings) return { parts: [], whole: true };
  return { parts: readings.map((norm, k) => [parts[k]!.id, norm]), whole: false };
}

/** The other form of words whose letters are the same and that are divided otherwise. */
function dividedAnew(olds: readonly Token[], news: readonly Slot[], form: Form): Other[] {
  // One text for each word: the read form of a divided word can be one for the whole.
  const wholes: { shown: string; other: string }[] = [];
  for (let k = 0; k < olds.length; k++) {
    const tokens = [olds[k]!];
    while (tokens.at(-1)!.joinNext && olds[k + 1]) tokens.push(olds[++k]!);
    wholes.push({
      shown: tokens.map((token) => tokenText(token, form)).join(''),
      other: form === 'read' ? tokens.map((token) => token.form).join('') : readingOf(tokens),
    });
  }
  const told: Other[] = news.map(() => ({ t: 'told', text: '', sure: true }));
  const add = (k: number, text: string, sure = true) => {
    const at = told[k] as Extract<Other, { t: 'told' }>;
    told[k] = { t: 'told', text: at.text + text, sure: at.sure && sure };
  };
  // Each word there was, in the pieces the new words have of it.
  let k = 0;
  let left = news[0]!.text.length;
  for (const { shown, other } of wholes) {
    const pieces: { k: number; text: string }[] = [];
    for (let at = 0; at < shown.length; ) {
      if (left === 0) left = news[++k]!.text.length;
      const length = Math.min(left, shown.length - at);
      pieces.push({ k, text: shown.slice(at, at + length) });
      at += length;
      left -= length;
    }
    const texts = pieces.map((piece) => piece.text);
    const divided = other === shown ? texts : divideReading(other, texts);
    pieces.forEach((piece, n) =>
      add(piece.k, divided?.[n]?.trim() || (n === 0 ? other : piece.text), divided !== null),
    );
  }
  return told;
}

/** The two forms of a word shown as `text`, as a token has them; a read form that had to be guessed waits for the editor's check. */
function bothForms(
  text: string,
  other: { text: string; sure: boolean },
  form: Form,
): Pick<Token, 'form' | 'norm' | 'unchecked'> {
  const [written, read] = form === 'written' ? [text, other.text] : [other.text, text];
  return {
    form: written,
    ...(read === written ? {} : { norm: read }),
    ...(read === written || other.sure ? {} : { unchecked: true }),
  };
}

/**
 * Give each new word of the range its language, in place: that of the
 * nearest word before it with one, else of the nearest after, looking
 * through the range, then the stream around it, then what lies outside the
 * stream; else none. Words kept keep theirs.
 */
function giveLanguages(
  ledger: Ledger,
  oldFrom: number,
  oldTo: number,
  newItems: Item[],
  byId: Map<Id, Item>,
  options: ReconcileOptions,
): void {
  const fresh = newItems.flatMap((item, i) => (isToken(item) && !byId.has(item.id) ? [i] : []));
  if (fresh.length === 0) return;
  const setLang = (i: number, lang: string) => {
    newItems[i] = { ...(newItems[i] as Token), lang };
  };
  // The items of the stream before and after the range read back, by where they stood.
  const before = ledger.spans.filter((s) => s.to <= oldFrom).map((s) => byId.get(s.id));
  const after = ledger.spans.filter((s) => s.from >= oldTo).map((s) => byId.get(s.id));
  const langOf = (item: Item | undefined): string | undefined =>
    isToken(item) ? item.lang : undefined;
  let carried = findLast(before, langOf) ?? options.outside?.before;
  for (let i = 0; i < newItems.length; i++) {
    const lang = langOf(newItems[i]);
    if (lang !== undefined) carried = lang;
    else if (carried !== undefined && fresh.includes(i)) setLang(i, carried);
  }
  carried = after.map(langOf).find((lang) => lang !== undefined) ?? options.outside?.after;
  for (let i = newItems.length - 1; i >= 0; i--) {
    const lang = langOf(newItems[i]);
    if (lang !== undefined) carried = lang;
    else if (carried !== undefined && fresh.includes(i)) setLang(i, carried);
  }
}

function findLast<T, U>(items: T[], pick: (item: T) => U | undefined): U | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const value = pick(items[i]!);
    if (value !== undefined) return value;
  }
  return undefined;
}

/** Old word items whose mapped range still overlaps a slot, in order, not yet taken. */
function overlapping(mapped: MappedSpan[], slot: Slot, taken: Set<Id>): MappedSpan[] {
  return mapped.filter(
    (m) =>
      !taken.has(m.span.id) &&
      m.span.kind !== 'break' &&
      m.to > m.from &&
      m.from < slot.to &&
      m.to > slot.from,
  );
}

/** Index pairs of a longest common subsequence of two word lists. */
function lcsPairs(a: string[], b: string[]): [number, number][] {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];
  const dp: number[][] = [];
  for (let i = 0; i <= n; i++) dp.push(new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const out: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/** UTF-16 offset of a code point index in a string. */
function utf16Offset(text: string, codePoints: number): number {
  return Array.from(text).slice(0, codePoints).join('').length;
}

/** Code point index of a UTF-16 offset in a string. */
function codePointIndex(text: string, utf16: number): number {
  return Array.from(text.slice(0, utf16)).length;
}

/** A token's new fields after the text of a word that has two forms was changed in the one shown. */
function updateBoth(
  old: Token,
  text: string,
  form: Form,
  mapped: MappedSpan,
  changes: ChangeSet,
  other: Other,
): { token: Token; changed: boolean; fields: Record<string, unknown> } {
  const now: Pick<Token, 'form' | 'norm' | 'unchecked' | 'marks'> = {
    form: old.form,
    ...(old.norm !== undefined ? { norm: old.norm } : {}),
    ...(old.unchecked ? { unchecked: true } : {}),
  };
  const shown = tokenText(old, form);
  if (other.t === 'typed') {
    now.form = text;
    delete now.norm;
    delete now.unchecked;
  } else if (other.t === 'told') {
    delete now.norm;
    Object.assign(now, bothForms(text, other, form));
    if (now.norm === undefined) delete now.unchecked;
  } else if (shown === text) {
    return { token: old, changed: false, fields: {} };
  } else {
    const own = other.parts.find(([id]) => id === old.id)?.[1];
    if (own !== undefined) now.norm = own;
    if (form === 'read') {
      now.norm = text;
      delete now.unchecked;
    } else {
      // The first part of a divided word may have the read form of the whole, which a later one says nothing of.
      if (now.norm === undefined && !other.whole) now.norm = old.form;
      now.form = text;
      now.unchecked = true;
    }
    // Of a divided word each part says how it reads, also where that is as it is written.
    if (now.norm === now.form && other.parts.length === 0) delete now.norm;
    if (now.norm === undefined || now.norm === now.form) delete now.unchecked;
  }
  if (now.form !== old.form) {
    now.marks =
      form === 'written'
        ? mapMarks(old.marks, mapped.span, changes, old.form, now.form)
        : marksWithin(old.marks, Array.from(now.form).length);
  } else now.marks = old.marks;
  const fields: Record<string, unknown> = {};
  const token: Token = { ...old };
  for (const key of ['form', 'norm', 'unchecked', 'marks'] as const) {
    if (now[key] === old[key]) continue;
    fields[key] = now[key];
    if (now[key] === undefined) delete token[key];
    else Object.assign(token, { [key]: now[key] });
  }
  return { token, changed: Object.keys(fields).length > 0, fields };
}

/** Ranged marks of a written form that has become shorter at its end, or another. */
function marksWithin(marks: Mark[] | undefined, length: number): Mark[] | undefined {
  const out = marks?.flatMap((mark) => {
    if (mark.from === undefined || mark.to === undefined) return [mark];
    const to = Math.min(mark.to, length);
    return to > mark.from ? [{ ...mark, to }] : [];
  });
  return out?.length ? out : undefined;
}

/** A token's new fields after its text in the current form changed. */
function updateToken(
  old: Token,
  text: string,
  form: Form,
  mapped: MappedSpan,
  changes: ChangeSet,
  needsCheck: (token: Token, newForm: string) => boolean,
): { token: Token; changed: boolean; fields: Record<string, unknown> } {
  const span = mapped.span;
  const shown = tokenText(old, form);
  if (shown === text) return { token: old, changed: false, fields: {} };
  const fields: Record<string, unknown> = {};
  const token: Token = { ...old };
  if (form === 'read') {
    if (text === old.form) {
      fields.norm = undefined;
      delete token.norm;
    } else {
      fields.norm = text;
      token.norm = text;
    }
    if (old.unchecked) {
      fields.unchecked = undefined;
      delete token.unchecked;
    }
  } else {
    fields.form = text;
    token.form = text;
    const marks = mapMarks(old.marks, span, changes, old.form, text);
    if (marks !== old.marks) {
      fields.marks = marks;
      if (marks) token.marks = marks;
      else delete token.marks;
    }
    if (old.norm !== undefined && old.norm === text) {
      fields.norm = undefined;
      delete token.norm;
      if (old.unchecked) {
        fields.unchecked = undefined;
        delete token.unchecked;
      }
    } else if (needsCheck(old, text)) {
      fields.unchecked = true;
      token.unchecked = true;
    }
  }
  return { token, changed: true, fields };
}

/**
 * Ranged marks of a token moved through the change set. Mark offsets count
 * code points of the written form; the change set counts UTF-16 units. A
 * word replaced whole keeps its marks where the old text survives inside
 * the new; otherwise marks left empty are dropped.
 */
function mapMarks(
  marks: Mark[] | undefined,
  span: Span,
  changes: ChangeSet,
  oldText: string,
  newText: string,
): Mark[] | undefined {
  if (!marks || marks.length === 0) return marks;
  const out: Mark[] = [];
  const newFrom = changes.mapPos(span.from, -1);
  const newLength = Array.from(newText).length;
  const shift = newText.includes(oldText)
    ? codePointIndex(newText, newText.indexOf(oldText))
    : null;
  for (const mark of marks) {
    if (mark.from === undefined || mark.to === undefined) {
      out.push(mark);
      continue;
    }
    const startPos = span.from + utf16Offset(oldText, mark.from);
    const endPos = span.from + utf16Offset(oldText, mark.to);
    let from = codePointIndex(newText, Math.max(0, changes.mapPos(startPos, 1) - newFrom));
    let to = codePointIndex(newText, Math.max(0, changes.mapPos(endPos, -1) - newFrom));
    if (!(to > from && to <= newLength) && shift !== null) {
      from = shift + mark.from;
      to = shift + mark.to;
    }
    if (to > from && from >= 0 && to <= newLength) out.push({ ...mark, from, to });
  }
  return out.length ? out : undefined;
}

/**
 * Operations turning the old items of the range into the new ones: deletes
 * and inserts when kept items stay in order, otherwise one replace.
 */
function structuralOps(stream: Stream, oldIds: Id[], newItems: Item[], byId: Map<Id, Item>): Op[] {
  const oldSet = new Set(oldIds);
  const kept = newItems.map((i) => i.id).filter((id) => byId.has(id) && oldSet.has(id));
  const keptSet = new Set(kept);
  const keptOldOrder = oldIds.filter((id) => keptSet.has(id));
  const sameOrder = kept.every((id, i) => id === keptOldOrder[i]);
  if (!sameOrder) {
    return [{ t: 'replace', ids: oldIds, items: newItems }];
  }
  const ops: Op[] = [];
  const removed = oldIds.filter((id) => !keptSet.has(id));
  if (removed.length) ops.push({ t: 'delete', ids: removed });
  let run: Item[] = [];
  let after: Id | null = predecessorOf(stream, oldIds);
  for (const item of newItems) {
    if (keptSet.has(item.id)) {
      if (run.length) ops.push({ t: 'insert', after, items: run.map(stripSegmentOfKept) });
      run = [];
      after = item.id;
    } else run.push(item);
  }
  if (run.length) ops.push({ t: 'insert', after, items: run });
  return ops;
}

function stripSegmentOfKept(item: Item): Item {
  return item;
}

function predecessorOf(stream: Stream, oldIds: Id[]): Id | null {
  if (oldIds.length === 0)
    return stream.items.length ? stream.items[stream.items.length - 1]!.id : null;
  const index = stream.items.findIndex((i) => i.id === oldIds[0]);
  return index > 0 ? stream.items[index - 1]!.id : null;
}

/** Set or clear the join between a token and the next (a word divided at a line's end). */
export function setJoin(token: Token, join: boolean): Op {
  return { t: 'set', id: token.id, fields: { joinNext: join ? true : undefined } };
}

/** Whether the stream is empty of text. */
export function isEmpty(stream: Stream): boolean {
  return !stream.items.some(isToken);
}

export { ChangeSet, Text };
