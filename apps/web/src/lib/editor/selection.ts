/**
 * From document positions to items: the tokens a selection covers, the
 * token at the caret, and where an item inserted at the caret goes.
 */

import { isToken, type Id, type Item, type Obj, type Op, type Token } from '@varians/core';
import { OBJECT_CHAR, spansIn, tokenText, type Form, type Ledger, type Span } from './bridge.ts';
import { codePointIndex } from './unicode.ts';

export interface SelectionTokens {
  tokenIds: Id[];
  caret: Id | null;
}

/** The token at a position: the one containing it, else the one ending there, else the one starting there. */
export function tokenSpanAt(ledger: Ledger, pos: number): Span | undefined {
  let ending: Span | undefined;
  let starting: Span | undefined;
  for (const span of ledger.spans) {
    if (span.from > pos) break;
    if (span.kind !== 'token') continue;
    if (span.from < pos && pos < span.to) return span;
    if (span.to === pos) ending = span;
    else if (span.from === pos) starting = span;
  }
  return ending ?? starting;
}

/**
 * The word a command typed at the caret is for: the one the caret stands in,
 * else the last before it on its line, which a space may follow, else the one
 * the caret stands at the beginning of.
 */
export function wordBefore(ledger: Ledger, pos: number): Span | undefined {
  let before: Span | undefined;
  for (const span of ledger.spans) {
    if (span.from >= pos) {
      if (before || span.kind !== 'token' || span.from > pos) break;
      return span;
    }
    if (span.kind === 'break') before = undefined;
    else if (span.kind === 'token') before = span;
  }
  return before;
}

export function tokenAt(ledger: Ledger, byId: Map<Id, Item>, pos: number): Token | null {
  const span = tokenSpanAt(ledger, pos);
  const token = span ? byId.get(span.id) : undefined;
  return isToken(token) ? token : null;
}

/** The tokens a selection covers and the token at its head. */
export function selectionTokens(
  ledger: Ledger,
  from: number,
  to: number,
  head: number,
): SelectionTokens {
  if (from > to) [from, to] = [to, from];
  const tokenIds = spansIn(ledger, from, to)
    .filter((s) => s.kind === 'token')
    .map((s) => s.id);
  const caret = tokenSpanAt(ledger, head);
  return { tokenIds, caret: caret ? caret.id : null };
}

/**
 * Where something that never divides a word goes: at the caret, and where the
 * caret stands inside a word, after it. A word divided at the end of a line is
 * one word, and the caret at its hyphen stands inside it.
 */
export function pastWord(ledger: Ledger, byId: Map<Id, Item>, pos: number): number {
  let begins: number | null = null;
  for (const span of ledger.spans) {
    if (span.kind === 'break') continue;
    const item = byId.get(span.id);
    if (!isToken(item)) {
      begins = null;
      continue;
    }
    begins ??= span.from;
    if (item.joinNext) continue;
    if (begins < pos && pos < span.to) return span.to;
    if (span.from >= pos) break;
    begins = null;
  }
  return pos;
}

export interface Insertion {
  /** The shown item the new item follows; null when it comes first. */
  after: Id | null;
  /**
   * The word or object the new item goes directly before: the caret stands at
   * its beginning, and not at the end of the word before it. Null where there
   * is none.
   */
  before: Id | null;
  /** The token to divide first, at this code point of its written form, when the caret stands inside a word. */
  split: { id: Id; at: number } | null;
  /** The text change that shows the item. */
  change: { from: number; to: number; insert: string };
  /** Where the caret goes afterwards. */
  caret: number;
}

/**
 * Where an object or a break typed at `pos` goes. Inside a word the word is
 * divided; between words the whitespace between them is replaced.
 */
export function planInsertion(
  ledger: Ledger,
  byId: Map<Id, Item>,
  form: Form,
  pos: number,
  kind: 'object' | 'break',
): Insertion {
  const shown = kind === 'object' ? OBJECT_CHAR : '\n';
  let prev: Span | undefined;
  let next: Span | undefined;
  for (const span of ledger.spans) {
    if (span.from < pos && pos < span.to) {
      const item = byId.get(span.id);
      if (span.kind === 'token' && isToken(item) && !(form === 'read' && item.norm !== undefined)) {
        const text = ledger.text.slice(span.from, span.to);
        const left = text.slice(0, pos - span.from);
        const right = text.slice(pos - span.from);
        const insert = kind === 'object' ? `${left} ${shown} ${right}` : `${left}\n${right}`;
        return {
          after: span.id,
          before: null,
          split: { id: span.id, at: codePointIndex(tokenText(item, form), pos - span.from) },
          change: { from: span.from, to: span.to, insert },
          caret: span.from + left.length + (kind === 'object' ? 2 : 1),
        };
      }
      // Inside an object, or a read form that cannot be divided: insert after it.
      prev = span;
      next = undefined;
      pos = span.to;
      break;
    }
    if (span.to <= pos) prev = span;
    else if (span.from >= pos) {
      next = span;
      break;
    }
  }
  if (!next) next = ledger.spans.find((s) => s.from >= pos);
  const from = prev ? prev.to : 0;
  const to = next ? next.from : ledger.text.length;
  const directly =
    next && next.kind !== 'break' && (!prev || prev.kind === 'break' || pos === next.from);
  const beside = {
    after: prev ? prev.id : null,
    before: directly ? next!.id : null,
  };
  if (kind === 'break') {
    return {
      ...beside,
      split: null,
      change: { from, to, insert: '\n' },
      caret: from + 1,
    };
  }
  const before = prev && prev.kind !== 'break' ? ' ' : '';
  const afterward = next && next.kind !== 'break' ? ' ' : '';
  return {
    ...beside,
    split: null,
    change: { from, to, insert: `${before}${shown}${afterward}` },
    caret: from + before.length + shown.length,
  };
}

/**
 * The operations that put an object where `plan` says. Put in directly before
 * the first item of a segment, it is what the segment begins with, so that it
 * stands in the segment it was put before and not at the end of the one above.
 */
export function insertionOps(plan: Insertion, obj: Obj, byId: Map<Id, Item>, ids: () => Id): Op[] {
  const ops: Op[] = [];
  if (plan.split) ops.push({ t: 'split', id: plan.split.id, at: plan.split.at, newId: ids() });
  const next = plan.before ? byId.get(plan.before) : undefined;
  if (!next || next.kind === 'break' || !next.segment)
    return [...ops, { t: 'insert', after: plan.after, items: [obj] }];
  return [
    ...ops,
    { t: 'set', id: next.id, fields: { segment: null } },
    { t: 'insert', after: plan.after, items: [{ ...obj, segment: next.segment }] },
  ];
}
