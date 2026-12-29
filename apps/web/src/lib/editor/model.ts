/**
 * The editor's model: the items shown, the ledger over the document, and
 * how a change to either becomes operations on the whole stream.
 *
 * The component holds the whole stream; the model holds the part shown (a
 * page or everything) with its ledger aligned to the document text. A
 * CodeMirror change set goes through the bridge's `reconcile`; an edit made
 * by a command (a mark, a join, an object) goes through `applyOps`. Both end
 * in operations lifted to the whole stream, which the parent receives.
 */

import { Text, type ChangeSet } from '@codemirror/state';
import {
  applyOps,
  isBreak,
  isToken,
  newId,
  segmentAt,
  type Break,
  type Id,
  type Item,
  type Lineation,
  type Op,
  type SegmentStart,
  type Stream,
  type Token,
} from '@varians/core';
import { alignLedger } from './align.ts';
import {
  OBJECT_CHAR,
  reconcile,
  render,
  setJoin,
  spanOf,
  tokenText,
  type Form,
  type Ledger,
} from './bridge.ts';
import { liftToWhole, pageView, UNPLACED, type PageView } from './page.ts';
import { claimTypedWords } from './sources.ts';

export interface Model {
  form: Form;
  page: string | null;
  /** The items shown, with the page break that opens them where one page is shown. */
  view: PageView;
  /**
   * The segment the text before a page leaves running into it, when the
   * page is shown alone: its first word belongs to it unless it begins a
   * segment of its own. Edits on the page do not change it.
   */
  inherited: SegmentStart | null;
  /**
   * The languages of the nearest words before and after the items shown,
   * in the rest of the stream, when one page is shown alone: a word typed
   * on a page with no word in a language takes these.
   */
  outside: { before?: string; after?: string };
  /**
   * The first word or object after the items shown, when one page is shown
   * alone, and whether a segment begins with it: where the words a segment
   * began with are deleted at the end of the page, it begins there. `form` is
   * its written form where it is a word, and `read` whether it has a read
   * form of its own.
   */
  following: { id: Id; begins: boolean; form?: string; read?: boolean } | null;
  /**
   * The word letters are being typed directly before, as it was before them,
   * with those letters: when a space is typed after them they are a word of
   * their own, and it is the word it was. Null after every other edit.
   */
  typedBefore: { word: Token; letters: string } | null;
  /** The words have two forms: what is typed in a word changes the one shown alone. */
  twoForms: boolean;
  /**
   * The words typed or pasted since the caret came to where they are: until
   * it leaves them they are being typed, and what is changed in them is
   * changed in both forms.
   */
  fresh: ReadonlySet<Id>;
  /** Where each shown item stands in the document text. */
  ledger: Ledger;
  byId: Map<Id, Item>;
  segmentLabels: Record<string, string>;
  pageLabels: Record<string, string>;
  /**
   * An edition's text: the kind of a paragraph that is not marked, each
   * paragraph being verse, shown in the lines its breaks make, or prose,
   * whose line breaks are not shown. Null for a transcript, whose lines are
   * always shown.
   */
  lineation: Lineation | null;
  /** The document's words do not match the stream's: the document must be reset to the canonical text. */
  misaligned: boolean;
}

export interface ModelOptions {
  form: Form;
  /** The words have two forms, of which `form` is the one shown. */
  twoForms?: boolean;
  page?: string | null;
  /** The witness's pages in order, for where a page's break is made. */
  pageOrder?: readonly string[];
  segmentLabels?: Record<string, string>;
  pageLabels?: Record<string, string>;
  /** An edition's text: the kind of a paragraph that is not marked. Absent for a transcript. */
  lineation?: Lineation | null;
}

/** What a change meant beyond its text, carried on the transaction. */
export interface Intent {
  /** Join this token with the next: the user divided a word at a line's end with a hyphen. */
  join?: Id;
  /** Clear this token's join: the user joined the lines again. */
  unjoin?: Id;
  /** The line break the change made is a paragraph break, of this kind where it is marked. */
  paragraph?: { lineation?: Lineation };
}

export interface ModelChange {
  model: Model;
  /** Operations on the whole stream. */
  ops: Op[];
  /** Operations on the shown items that undo the edit. */
  reverse: Op[];
  /**
   * For a change the user typed: the operations on the shown items, with
   * their reverse. The history undoes the text with these, so that words
   * deleted and brought back are the same words (with their zones,
   * features and read forms), not new ones that look alike.
   */
  typed?: { ops: Op[]; reverse: Op[]; beyond?: Beyond };
}

/** Operations on an item after those shown (`Model.following`), and their reverse. */
export interface Beyond {
  ops: Op[];
  reverse: Op[];
}

const NONE: ReadonlySet<Id> = new Set();

/** The model once the caret stands elsewhere: a word just typed is a word like the others when it has been left. */
export function afterCaret(model: Model, pos: number): Model {
  if (model.fresh.size === 0) return model;
  const beside = model.ledger.spans.some(
    (span) => span.from <= pos && pos <= span.to && model.fresh.has(span.id),
  );
  return beside ? model : { ...model, fresh: NONE };
}

function index(stream: Stream): Map<Id, Item> {
  return new Map(stream.items.map((item) => [item.id, item] as const));
}

function finish(
  base: Omit<Model, 'ledger' | 'byId' | 'misaligned'>,
  canonical: Ledger,
  docText?: string,
): Model {
  const aligned = docText === undefined ? canonical : alignLedger(canonical, docText);
  return {
    ...base,
    ledger: aligned ?? canonical,
    byId: index(base.view.stream),
    misaligned: aligned === null,
  };
}

/** The model of a stream (or one of its pages); aligned to `docText` when the document already exists. */
export function buildModel(whole: Stream, options: ModelOptions, docText?: string): Model {
  const page = options.page ?? null;
  const view = pageView(whole, page, options.pageOrder);
  const base = {
    form: options.form,
    page,
    view,
    inherited: inheritedSegment(whole, view, page),
    outside: outsideLanguages(whole, view, page),
    following: followingItem(whole, view, page),
    typedBefore: null,
    twoForms: options.twoForms ?? options.form === 'read',
    fresh: NONE,
    segmentLabels: options.segmentLabels ?? {},
    pageLabels: options.pageLabels ?? {},
    lineation: options.lineation ?? null,
  };
  return finish(base, render(view.stream, options.form), docText);
}

/** The segment running into a page from the text before it; null for the whole stream, the text on no page, or unassigned text. */
function inheritedSegment(whole: Stream, view: PageView, page: string | null): SegmentStart | null {
  if (page === null || page === UNPLACED) return null;
  const before = view.anchor
    ? whole.items.indexOf(view.anchor)
    : view.missing?.after
      ? whole.items.findIndex((item) => item.id === view.missing!.after)
      : -1;
  const start = before >= 0 ? segmentAt(whole, before) : undefined;
  return start && start.segmentId !== null ? start : null;
}

/** The languages of the nearest words with one before and after the items shown, in the rest of the stream. */
function outsideLanguages(
  whole: Stream,
  view: PageView,
  page: string | null,
): { before?: string; after?: string } {
  if (page === null) return {};
  const items = whole.items;
  const shown = view.stream.items;
  let start: number;
  let end: number;
  if (shown.length) {
    start = items.indexOf(shown[0]!);
    end = items.indexOf(shown[shown.length - 1]!);
  } else if (view.anchor) {
    start = end = items.indexOf(view.anchor);
  } else {
    const after = view.missing?.after;
    start = end = after ? items.findIndex((item) => item.id === after) : -1;
  }
  const out: { before?: string; after?: string } = {};
  for (let i = shown.length ? start - 1 : start; i >= 0; i--) {
    const item = items[i];
    if (isToken(item) && item.lang !== undefined) {
      out.before = item.lang;
      break;
    }
  }
  for (let i = end + 1; i < items.length; i++) {
    const item = items[i];
    if (isToken(item) && item.lang !== undefined) {
      out.after = item.lang;
      break;
    }
  }
  return out;
}

/** The first word or object after the items of a page shown alone. */
function followingItem(whole: Stream, view: PageView, page: string | null): Model['following'] {
  if (page === null) return null;
  const last = view.stream.items.at(-1)?.id ?? view.anchor?.id ?? view.missing?.after;
  const end = last ? whole.items.findIndex((item) => item.id === last) : -1;
  const next = whole.items.slice(end + 1).find((item) => !isBreak(item));
  if (!next || isBreak(next)) return null;
  return {
    id: next.id,
    begins: next.segment !== undefined,
    ...(isToken(next) ? { form: next.form, read: next.norm !== undefined } : {}),
  };
}

/** The model after operations on the item that follows those shown. */
function afterBeyond(model: Model, ops: Op[]): Model {
  let following = model.following;
  for (const op of ops) {
    if (op.t !== 'set' || op.id !== following?.id) continue;
    if ('segment' in op.fields) following = { ...following, begins: Boolean(op.fields.segment) };
    if ('norm' in op.fields) following = { ...following, read: typeof op.fields.norm === 'string' };
  }
  return following === model.following ? model : { ...model, following };
}

/** The canonical text of the shown items. */
export function canonicalText(model: Model): string {
  return render(model.view.stream, model.form).text;
}

/**
 * Where new items belong when the changed lines held no items (an empty line
 * in the middle of the text, or the line before a leading page break): after
 * the item that stands before the change. The bridge falls back to the
 * stream's last item there, which would send the new words to the end of the
 * stream. Undefined when the changed lines hold items and the bridge's own
 * placement stands.
 */
export function predecessorOfChange(ledger: Ledger, changes: ChangeSet): Id | null | undefined {
  const oldDoc = Text.of(ledger.text.split('\n'));
  const newDoc = changes.apply(oldDoc);
  const inverted = changes.invert(oldDoc);
  let changedFrom = Infinity;
  let changedTo = -Infinity;
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    changedFrom = Math.min(changedFrom, fromB);
    changedTo = Math.max(changedTo, toB);
  });
  if (changedFrom === Infinity) return undefined;
  const rangeFrom = Math.min(newDoc.lineAt(Math.min(changedFrom, newDoc.length)).from, changedFrom);
  const rangeTo = Math.max(newDoc.lineAt(Math.min(changedTo, newDoc.length)).to, changedTo);
  const oldFrom = inverted.mapPos(rangeFrom, -1);
  const oldTo = inverted.mapPos(rangeTo, 1);
  if (ledger.spans.some((s) => s.from < oldTo && s.to > oldFrom)) return undefined;
  let predecessor: Id | null = null;
  for (const span of ledger.spans) {
    if (span.to <= oldFrom) predecessor = span.id;
    else break;
  }
  return predecessor;
}

function tokenIn(stream: Stream, id: Id): Token | undefined {
  const item = stream.items.find((i) => i.id === id);
  return isToken(item) ? item : undefined;
}

/**
 * The operations that make the token `id`, joined to the next, unassigned as
 * the next is, both being one word: the other half of an unassigned word just
 * divided (`fresh`) is unassigned with it, and of two words made one, neither
 * is unless both were.
 */
export function joinedAlike(stream: Stream, id: Id, fresh: (id: Id) => boolean): Op[] {
  const at = stream.items.findIndex((item) => item.id === id);
  const first = stream.items[at];
  const next = stream.items.slice(at + 1).find((item) => !isBreak(item));
  if (!isToken(first) || !isToken(next) || Boolean(first.unassigned) === Boolean(next.unassigned))
    return [];
  if (first.unassigned && fresh(next.id))
    return [{ t: 'set', id: next.id, fields: { unassigned: true } }];
  const unassigned = first.unassigned ? first : next;
  return [{ t: 'set', id: unassigned.id, fields: { unassigned: null } }];
}

function intentOps(sub: Stream, intent: Intent | undefined, known: Map<Id, Item>): Op[] {
  const ops: Op[] = [];
  if (!intent) return ops;
  if (intent.join) {
    const token = tokenIn(sub, intent.join);
    if (token && !token.joinNext) ops.push(setJoin(token, true));
    ops.push(...joinedAlike(sub, intent.join, (id) => !known.has(id)));
  }
  if (intent.unjoin) {
    const token = tokenIn(sub, intent.unjoin);
    if (token && token.joinNext) ops.push(setJoin(token, false));
  }
  return ops;
}

/**
 * The operations of a change that made one line break, with that break a
 * paragraph break of the kind given (none: of the edition's own).
 */
function paragraphOps(before: Stream, ops: Op[], lineation: Lineation | undefined): Op[] {
  const known = new Set(before.items.map((item) => item.id));
  const made = (item: Item): item is Break => isBreak(item) && !known.has(item.id);
  const paragraph = (brk: Break): Break => ({
    ...brk,
    type: 'paragraph',
    ...(lineation ? { lineation } : {}),
  });
  const turn = (items: Item[]): Item[] =>
    items.map((item) => (made(item) ? paragraph(item) : item));
  return ops.map((op) =>
    op.t === 'insert' || op.t === 'replace' ? { ...op, items: turn(op.items) } : op,
  );
}

function commit(
  model: Model,
  sub: Stream,
  ops: Op[],
  docText: string,
  ids: () => Id,
  canonical?: Ledger,
): Omit<ModelChange, 'reverse'> {
  const lifted = liftToWhole(ops, model.view, ids);
  const view: PageView = {
    stream: sub,
    anchor: lifted.anchor,
    missing: lifted.missing,
    trailingBreak: model.view.trailingBreak,
  };
  const next = finish(
    { ...model, view, typedBefore: null },
    canonical ?? render(sub, model.form),
    docText,
  );
  return { model: next, ops: lifted.ops };
}

/** The one replacement a change set makes; null when it makes several. */
function oneChange(changes: ChangeSet): { from: number; to: number; insert: string } | null {
  const found: { from: number; to: number; insert: string }[] = [];
  changes.iterChanges((from, to, _fromB, _toB, inserted) =>
    found.push({ from, to, insert: inserted.toString() }),
  );
  return found.length === 1 ? found[0]! : null;
}

/** The letters typed directly before a word after a change, where that is what the change goes on with. */
function lettersBefore(model: Model, changes: ChangeSet): Model['typedBefore'] {
  const change = oneChange(changes);
  if (!change || /\s/u.test(change.insert) || change.insert.includes(OBJECT_CHAR)) return null;
  const known = model.typedBefore;
  const span = known
    ? spanOf(model.ledger, known.word.id)
    : model.ledger.spans.find((s) => s.kind === 'token' && s.from === change.from);
  if (!span) return null;
  const letters = known?.letters ?? '';
  const [from, to] = [change.from - span.from, change.to - span.from];
  // Beside the letters typed: the word itself is changed, or another one is typed before.
  if (from < 0 || to > letters.length)
    return known ? lettersBefore({ ...model, typedBefore: null }, changes) : null;
  const next = letters.slice(0, from) + change.insert + letters.slice(to);
  const word = known?.word ?? model.byId.get(span.id);
  return next !== '' && isToken(word) ? { word, letters: next } : null;
}

/**
 * The operations of a space or a line break typed after letters that were
 * typed directly before a word: the letters are a new word, which the segment
 * the other began now begins with, and the other is the word it was, with its
 * id, its forms and its features.
 */
function wordBefore(model: Model, changes: ChangeSet, ids: () => Id): Op[] | null {
  const change = oneChange(changes);
  const typed = model.typedBefore;
  if (!change || !typed || change.from !== change.to || !/^\s$/u.test(change.insert)) return null;
  const { word, letters } = typed;
  const span = spanOf(model.ledger, word.id);
  const now = model.byId.get(word.id);
  if (!span || !isToken(now) || change.from !== span.from + letters.length) return null;
  if (tokenText(now, model.form) !== letters + tokenText(word, model.form)) return null;
  const items = model.view.stream.items;
  const index = items.indexOf(now);
  const before = items.slice(0, index);
  const lang =
    before.findLast((item): item is Token => isToken(item) && item.lang !== undefined)?.lang ??
    model.outside.before ??
    word.lang;
  const made: Item[] = [
    {
      kind: 'token',
      id: ids(),
      ...(lang !== undefined ? { lang } : {}),
      form: letters,
      ...(now.segment ? { segment: now.segment } : {}),
    },
  ];
  if (change.insert === '\n') made.push({ kind: 'break', id: ids(), type: 'line' });
  const fields: Record<string, unknown> = {
    form: word.form,
    norm: word.norm ?? null,
    unchecked: word.unchecked ?? null,
    marks: word.marks ?? null,
  };
  // In an edition the letters typed made the word the editor's: it is its witness's again.
  if (now.source !== word.source) fields.source = word.source ?? null;
  if (now.segment) fields.segment = null;
  return [
    { t: 'set', id: word.id, fields },
    { t: 'insert', after: index > 0 ? items[index - 1]!.id : null, items: made },
  ];
}

/**
 * A change set the user made to the document, as operations: the bridge
 * reads the changed lines back into items, then the intent (a join set or
 * cleared) is applied.
 */
export function reconcileModel(
  model: Model,
  changes: ChangeSet,
  docText: string,
  intent?: Intent,
  ids: () => Id = newId,
): ModelChange {
  const apart = intent ? null : wordBefore(model, changes, ids);
  if (apart) {
    const applied = applyOps(model.view.stream, apart);
    const done = commit(model, applied.stream, apart, docText, ids);
    const typed = { ops: apart, reverse: applied.reverse };
    const made = apart.flatMap((op) => (op.t === 'insert' ? op.items.map((item) => item.id) : []));
    done.model.fresh = new Set([...model.fresh, ...made]);
    return { ...done, reverse: applied.reverse, typed };
  }
  const r = reconcile(model.view.stream, model.ledger, changes, model.form, {
    ids,
    outside: model.outside,
    twoForms: model.twoForms,
    fresh: model.fresh,
  });
  let ops = r.ops;
  let sub = r.stream;
  let canonical: Ledger | undefined = r.ledger;
  const predecessor = ops.length ? predecessorOfChange(model.ledger, changes) : undefined;
  if (predecessor !== undefined) {
    const items = model.view.stream.items;
    const last = items.length ? items[items.length - 1]!.id : null;
    if (predecessor !== last) {
      ops = ops.map((op) =>
        op.t === 'insert' && op.after === last ? { ...op, after: predecessor } : op,
      );
      sub = applyOps(model.view.stream, ops).stream;
      canonical = undefined;
    }
  }
  if (intent?.paragraph) {
    ops = paragraphOps(model.view.stream, ops, intent.paragraph.lineation);
    sub = applyOps(model.view.stream, ops).stream;
    canonical = undefined;
  }
  const extra = [
    ...intentOps(sub, intent, model.byId),
    // Undone with what was typed, so that a word restored is its witness's again.
    ...(model.lineation !== null ? claimTypedWords(model.view.stream, ops) : []),
  ];
  if (extra.length) {
    sub = applyOps(sub, extra).stream;
    ops = [...ops, ...extra];
    canonical = undefined;
  }
  const reverse = ops.length ? applyOps(model.view.stream, ops).reverse : [];
  const next = model.following;
  // A segment whose words on this page are deleted from the first one on begins on the next page.
  const begins = r.beyond && next && !next.begins ? { segment: r.beyond } : null;
  // A word that goes on on the next page has read forms by its parts, once one of them has its own.
  const reads = r.readBeyond && next?.form !== undefined && !next.read ? { norm: next.form } : null;
  const beyond: Beyond | undefined =
    begins || reads
      ? {
          ops: [{ t: 'set', id: next!.id, fields: { ...begins, ...reads } }],
          reverse: [
            {
              t: 'set',
              id: next!.id,
              fields: { ...(begins ? { segment: null } : {}), ...(reads ? { norm: null } : {}) },
            },
          ],
        }
      : undefined;
  const done = commit(model, sub, ops, docText, ids, canonical);
  done.model.typedBefore = lettersBefore(model, changes);
  if (r.fresh.length) done.model.fresh = new Set([...model.fresh, ...r.fresh]);
  return {
    model: beyond ? afterBeyond(done.model, beyond.ops) : done.model,
    ops: beyond ? [...done.ops, ...beyond.ops] : done.ops,
    reverse,
    typed: ops.length ? { ops, reverse, ...(beyond ? { beyond } : {}) } : undefined,
  };
}

/**
 * Operations on the shown items (an insert at the page's start has `after:
 * null`), applied and lifted. `docText` is the document after the change
 * that shows the edit, or the unchanged document when the edit has no text.
 * `beyond`: operations on the item after those shown, which go with it.
 */
export function editModel(
  model: Model,
  ops: Op[],
  docText: string,
  ids: () => Id = newId,
  beyond: Op[] = [],
): ModelChange {
  const applied = applyOps(model.view.stream, ops);
  const done = commit(model, applied.stream, ops, docText, ids);
  return {
    model: afterBeyond(done.model, beyond),
    ops: [...done.ops, ...beyond],
    reverse: applied.reverse,
  };
}

/** The same stream, labels and page, read in the other form. */
export function withForm(model: Model, form: Form, docText?: string): Model {
  return finish({ ...model, form }, render(model.view.stream, form), docText);
}
