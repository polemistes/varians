/**
 * Moving text in a stream, and keeping a transcript's pages in shape
 * (docs/design.md, sections 3.4 and 3.5).
 *
 * A transcript's stream has a fixed shape: the items before the first page
 * break are the text on no page ("Staging"); then each page break,
 * naming a page of the witness, opens that page's text. The page breaks
 * stand in the witness's order, no page is named twice, and a page break
 * carries no label.
 *
 * Segment membership flows: a word belongs to the segment whose start last
 * preceded it. Moving text changes what precedes what, so every move here is
 * followed by a repair of segment starts that keeps the segment of every
 * word as it was. The repair is one function, `repairSegmentStarts`, which
 * compares the stream before with the stream after. An unassigned word
 * belongs to no segment wherever it goes, and moving one changes no start but
 * the one it may carry for the word after it.
 */

import { newId } from '../ids.ts';
import {
  isBreak,
  isObj,
  isToken,
  isUnassigned,
  StreamError,
  type Break,
  type Id,
  type Item,
  type Obj,
  type SegmentStart,
  type Stream,
  type Token,
} from './items.ts';
import { applyOp, applyOps, type Op } from './ops.ts';
import { segmentRuns, segmentStartOf } from './words.ts';

/** Tokens and objects: the items that belong to segments. Breaks do not, nor do unassigned words. */
function isContent(item: Item | undefined): item is Token | Obj {
  return (isToken(item) || isObj(item)) && !isUnassigned(item);
}

function isPageBreakItem(item: Item | undefined): item is Break {
  return isBreak(item) && item.type === 'page';
}

/**
 * The line break that text leaving a place orphans, given the items now
 * either side of the place: at the start of a page's text (or of the text),
 * a break that would leave an empty first line, and at the end of one, the
 * break before it, so that the empty line the text left is not kept. Null
 * when no line break is left over. `leaving` holds ids of items that go with
 * the text, which are not left over.
 */
export function orphanedLineBreak(
  previous: Item | undefined,
  next: Item | undefined,
  leaving: ReadonlySet<Id> = new Set(),
): Id | null {
  const plainLine = (item: Item | undefined): item is Break =>
    isBreak(item) && item.type === 'line' && !leaving.has(item.id);
  if ((previous === undefined || isBreak(previous)) && plainLine(next) && !next.rend)
    return next.id;
  if (plainLine(previous) && (next === undefined || isPageBreakItem(next))) return previous.id;
  return null;
}

/** The segment of every token and object by flow, and its place in its segment's content order. */
function membership(stream: Stream): { segment: Map<Id, Id | null>; rank: Map<Id, number> } {
  const segment = new Map<Id, Id | null>();
  const rank = new Map<Id, number>();
  const runs = segmentRuns(stream);
  const bySegment = new Map<Id, typeof runs>();
  for (const run of runs) {
    for (let i = run.from; i < run.to; i++) {
      const item = stream.items[i]!;
      if (isContent(item)) segment.set(item.id, run.segmentId);
    }
    if (run.segmentId === null) continue;
    const list = bySegment.get(run.segmentId) ?? [];
    list.push(run);
    bySegment.set(run.segmentId, list);
  }
  for (const list of bySegment.values()) {
    list.sort((a, b) => a.part - b.part || a.from - b.from);
    let n = 0;
    for (const run of list) {
      for (let i = run.from; i < run.to; i++) {
        const item = stream.items[i]!;
        if (isContent(item)) rank.set(item.id, n++);
      }
    }
  }
  return { segment, rank };
}

/** The content item before each content item, ignoring breaks; null for the first. */
function predecessors(stream: Stream): Map<Id, Id | null> {
  const out = new Map<Id, Id | null>();
  let previous: Id | null = null;
  for (const item of stream.items) {
    if (!isContent(item)) continue;
    out.set(item.id, previous);
    previous = item.id;
  }
  return out;
}

/**
 * The segment starts of a stream as its content has them: for each token or
 * object that belongs to segments, the start it carries, or else the one that
 * the last unassigned word directly before it carries for it (`carrier`).
 * `next` tells for every unassigned item with a start the content after it
 * and whether a line ends between them, null at the end of the text.
 */
function contentStarts(stream: Stream): {
  starts: Map<Id, { start: SegmentStart; carrier?: Id }>;
  next: Map<Id, string | null>;
} {
  const starts = new Map<Id, { start: SegmentStart; carrier?: Id }>();
  const next = new Map<Id, string | null>();
  let waiting: { id: Id; start: SegmentStart; apart?: boolean }[] = [];
  for (const item of stream.items) {
    if (isBreak(item)) for (const carrier of waiting) carrier.apart = true;
    const start = segmentStartOf(item);
    if (isUnassigned(item)) {
      if (start) waiting.push({ id: item.id, start });
      continue;
    }
    if (!isContent(item)) continue;
    const carrier = waiting.at(-1);
    if (start) starts.set(item.id, { start });
    else if (carrier) starts.set(item.id, { start: carrier.start, carrier: carrier.id });
    for (const { id, apart } of waiting) next.set(id, apart ? `/${item.id}` : item.id);
    waiting = [];
  }
  for (const { id } of waiting) next.set(id, null);
  return { starts, next };
}

function sameStart(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * The `set` ops that give every token and object of `after` the segment it
 * had in `before`. Both streams hold the same tokens and objects (breaks may
 * differ); `after` is `before` with items moved.
 *
 * Only items whose preceding token or object changed (ignoring breaks) are
 * free to gain or lose a start; the starts of every other item are kept, and
 * for the segments the move concerns only their part numbers may change. For
 * each concerned segment, its runs after the move are its maximal stretches
 * (a kept start also begins one); one stretch carries no part, several are
 * numbered in the content order their first items had before. A stretch of
 * no segment that follows assigned text begins with `{ segmentId: null }`.
 *
 * A start that an unassigned word carries for the word after it is that word's:
 * it stays where it is while the two stand together, and goes to the word when
 * they are parted, if only by the end of a line.
 */
export function repairSegmentStarts(before: Stream, after: Stream): Op[] {
  return repairSegmentStartsFrom([before], after);
}

/**
 * The same repair where the items of `after` come from several streams:
 * each word keeps the segment it had in its own stream, and its preceding
 * word there. Used for an import, whose words keep the segments the file
 * gave them wherever they are placed. For a segment in more than one of
 * them, the earlier stream's runs come first in content order.
 */
export function repairSegmentStartsFrom(references: Stream[], after: Stream): Op[] {
  const memberOf = new Map<Id, Id | null>();
  const rank = new Map<Id, number>();
  const previousBefore = new Map<Id, Id | null>();
  const startBefore = new Map<Id, { start: SegmentStart; carrier?: Id }>();
  const carriedBefore = new Map<Id, string | null>();
  let offset = 0;
  for (const reference of references) {
    const found = membership(reference);
    for (const [id, seg] of found.segment) memberOf.set(id, seg);
    let most = 0;
    for (const [id, r] of found.rank) {
      rank.set(id, r + offset);
      most = Math.max(most, r + 1);
    }
    offset += most;
    for (const [id, previous] of predecessors(reference)) previousBefore.set(id, previous);
    const { starts, next } = contentStarts(reference);
    for (const [id, start] of starts) startBefore.set(id, start);
    for (const [id, following] of next) carriedBefore.set(id, following);
  }
  // An unassigned word parted from the word it carried a start for carries it no longer: the word has it.
  const ops: Op[] = [];
  const carried = contentStarts(after);
  const parted = new Set<Id>();
  for (const [id, following] of carried.next)
    if (carriedBefore.get(id) !== following) parted.add(id);
  for (const [id, { start, carrier }] of startBefore) {
    if (carrier === undefined) continue;
    if (carried.starts.get(id)?.carrier === carrier && !parted.has(carrier)) continue;
    parted.add(carrier);
    ops.push({ t: 'set', id, fields: { segment: start } });
  }
  for (const id of parted) ops.push({ t: 'set', id, fields: { segment: null } });
  if (ops.length > 0) after = applyOps(after, ops).stream;
  const startsAfter = contentStarts(after).starts;
  const previousAfter = predecessors(after);
  const touched = new Set<Id>();
  for (const [id, previous] of previousAfter) {
    if (!previousBefore.has(id)) {
      throw new StreamError(`item ${id} is not in the stream before the move`, 'invalid', [id]);
    }
    if (
      previousBefore.get(id) !== previous ||
      !sameStart(startBefore.get(id)?.start, startsAfter.get(id)?.start)
    )
      touched.add(id);
  }
  if (touched.size === 0) return ops;
  const concerned = new Set<Id | null>();
  for (const id of touched) concerned.add(memberOf.get(id) ?? null);

  // The stretches of `after`: a new one where membership changes or a kept start stands.
  interface Stretch {
    segmentId: Id | null;
    first: Item;
    /** A start stands before it, of its own segment or another: it needs one of its own. */
    hasPredecessor: boolean;
  }
  const stretches: Stretch[] = [];
  const firsts = new Set<Id>();
  let current: Stretch | null = null;
  // Unassigned words before the item that begin a segment: the item does not go on with the one before them.
  let interrupted = false;
  for (const item of after.items) {
    if (isUnassigned(item) && segmentStartOf(item)) interrupted = true;
    if (!isContent(item)) continue;
    const seg = memberOf.get(item.id) ?? null;
    const keptStart = !touched.has(item.id) && startsAfter.has(item.id);
    if (!current || current.segmentId !== seg || keptStart || interrupted) {
      current = { segmentId: seg, first: item, hasPredecessor: current !== null || interrupted };
      stretches.push(current);
      firsts.add(item.id);
    }
    interrupted = false;
  }

  // Part numbers of the concerned segments.
  const partOf = new Map<Id, number | undefined>();
  const bySegment = new Map<Id, Stretch[]>();
  for (const stretch of stretches) {
    if (stretch.segmentId === null || !concerned.has(stretch.segmentId)) continue;
    const list = bySegment.get(stretch.segmentId) ?? [];
    list.push(stretch);
    bySegment.set(stretch.segmentId, list);
  }
  for (const list of bySegment.values()) {
    if (list.length === 1) {
      partOf.set(list[0]!.first.id, undefined);
      continue;
    }
    const ordered = [...list].sort(
      (a, b) => (rank.get(a.first.id) ?? 0) - (rank.get(b.first.id) ?? 0),
    );
    ordered.forEach((stretch, k) => partOf.set(stretch.first.id, k + 1));
  }

  const stretchOf = new Map(stretches.map((s) => [s.first.id, s] as const));
  for (const item of after.items) {
    if (!isContent(item)) continue;
    const { start: existing, carrier } = startsAfter.get(item.id) ?? {};
    let wanted: SegmentStart | undefined = existing;
    const stretch = stretchOf.get(item.id);
    if (stretch) {
      if (stretch.segmentId !== null && concerned.has(stretch.segmentId)) {
        const part = partOf.get(item.id);
        wanted =
          part === undefined
            ? { segmentId: stretch.segmentId }
            : { segmentId: stretch.segmentId, part };
      } else if (stretch.segmentId === null) {
        if (stretch.hasPredecessor) wanted = { segmentId: null };
        else if (touched.has(item.id)) wanted = undefined;
      }
    } else if (touched.has(item.id)) {
      wanted = undefined;
    }
    if (sameStart(existing, wanted)) continue;
    // The word before that carries the start keeps it where only the part number is another.
    const at =
      carrier !== undefined && wanted?.segmentId === existing?.segmentId ? carrier : item.id;
    if (carrier !== undefined && at !== carrier)
      ops.push({ t: 'set', id: carrier, fields: { segment: null } });
    if (at === carrier || wanted !== undefined || segmentStartOf(item) !== undefined)
      ops.push({ t: 'set', id: at, fields: { segment: wanted ?? null } });
  }
  return ops;
}

/**
 * Move a contiguous run of items to stand after `after` (null: the start),
 * keeping the segment of every word: a `move` op followed by the `set` ops of
 * `repairSegmentStarts`. The run may not contain a page break.
 */
export function moveRun(stream: Stream, ids: Id[], after: Id | null): Op[] {
  if (ids.length === 0) return [];
  const moving = new Set(ids);
  const first = stream.items.findIndex((item) => item.id === ids[0]);
  if (first < 0) throw new StreamError(`no item ${ids[0]}`, 'missing', [ids[0]!]);
  for (let k = 0; k < ids.length; k++) {
    const item = stream.items[first + k];
    if (!item || item.id !== ids[k])
      throw new StreamError('moved items must be a contiguous run', 'invalid', ids);
    if (isPageBreakItem(item))
      throw new StreamError('a page break cannot be moved with text', 'invalid', [item.id]);
  }
  if (after !== null && moving.has(after)) {
    throw new StreamError('cannot move a run after one of its own items', 'invalid', ids);
  }
  const predecessor = first > 0 ? stream.items[first - 1]!.id : null;
  if (predecessor === after) return [];
  const op: Op = { t: 'move', ids, after };
  const moved = applyOp(stream, op).stream;
  return [op, ...repairSegmentStarts(stream, moved)];
}

/** Index of the page break naming `pageId`, or -1. */
function pageBreakIndex(stream: Stream, pageId: Id): number {
  return stream.items.findIndex((item) => isPageBreakItem(item) && item.pageId === pageId);
}

/** The last item of the stretch that ends before index `end` and begins after the page break before it; null when that stretch is empty. */
function stretchEnd(stream: Stream, opener: number, end: number): Item | null {
  return end - 1 > opener ? stream.items[end - 1]! : null;
}

/** Where a page's stretch is: the index of its break (-1 for Staging) and the exclusive end. */
function stretchBounds(stream: Stream, pageId: Id | null): { opener: number; end: number } | null {
  const items = stream.items;
  const opener = pageId === null ? -1 : pageBreakIndex(stream, pageId);
  if (pageId !== null && opener < 0) return null;
  let end = opener + 1;
  while (end < items.length && !isPageBreakItem(items[end])) end++;
  return { opener, end };
}

/**
 * Where a page break belongs when a page has none (I3): after the last item
 * of the nearest preceding page that has a break, else after the last item
 * of the text on no page, else at the start.
 */
export function pageBreakPlace(stream: Stream, pageId: Id, pageOrder: readonly Id[]): Id | null {
  const at = pageOrder.indexOf(pageId);
  for (let k = at - 1; k >= 0; k--) {
    const bounds = stretchBounds(stream, pageOrder[k]!);
    if (bounds) return stream.items[bounds.end - 1]!.id;
  }
  const unplaced = stretchBounds(stream, null)!;
  return unplaced.end > 0 ? stream.items[unplaced.end - 1]!.id : null;
}

export interface MoveToPageOptions {
  /** The witness's pages in order. */
  pageOrder: readonly Id[];
  /** A source of new ids, for a page break or line break the move creates. */
  ids?: () => Id;
}

/**
 * Move a run of items to the end of a page's text (`target` a page id) or of
 * the text on no page (`target` null): the page's break is created where it
 * has none, a line break is put before the run when the target's text is not
 * empty and does not end with a break, and a line break left orphaned at the
 * old place (at the start or end of a page's text, or doubled) is removed.
 * Every word keeps its segment.
 */
export function moveToPage(
  stream: Stream,
  ids: Id[],
  target: Id | null,
  options: MoveToPageOptions,
): Op[] {
  if (ids.length === 0) return [];
  const makeId = options.ids ?? newId;
  const moving = new Set(ids);
  const ops: Op[] = [];
  let current = stream;
  const push = (more: Op[]) => {
    if (more.length === 0) return;
    current = applyOps(current, more).stream;
    ops.push(...more);
  };
  const first = current.items.findIndex((item) => item.id === ids[0]);
  if (first < 0) throw new StreamError(`no item ${ids[0]}`, 'missing', [ids[0]!]);
  const oldPrevious = first > 0 ? current.items[first - 1]!.id : null;

  if (target !== null && pageBreakIndex(current, target) < 0) {
    if (!options.pageOrder.includes(target))
      throw new StreamError(`no page ${target}`, 'missing', [target]);
    const brk: Break = { kind: 'break', id: makeId(), type: 'page', pageId: target };
    push([
      { t: 'insert', after: pageBreakPlace(current, target, options.pageOrder), items: [brk] },
    ]);
  }
  const bounds = stretchBounds(current, target)!;
  const last = stretchEnd(current, bounds.opener, bounds.end);
  if (last && moving.has(last.id)) return ops; // Already at the end of the target.
  let after: Id | null = last
    ? last.id
    : bounds.opener >= 0
      ? current.items[bounds.opener]!.id
      : null;
  if (last && !isBreak(last)) {
    const brk: Break = { kind: 'break', id: makeId(), type: 'line' };
    push([{ t: 'insert', after: last.id, items: [brk] }]);
    after = brk.id;
  }
  const moveOp: Op = { t: 'move', ids, after };
  push([moveOp]);

  // An orphaned line break at the old place.
  const items = current.items;
  const prevIndex = oldPrevious === null ? -1 : items.findIndex((item) => item.id === oldPrevious);
  const prev = prevIndex >= 0 ? items[prevIndex] : undefined;
  const next = items[prevIndex + 1];
  const orphan = orphanedLineBreak(prev, next, moving);
  if (orphan !== null) push([{ t: 'delete', ids: [orphan] }]);
  return [...ops, ...repairSegmentStarts(stream, current)];
}

/**
 * Insert new items at the end of a page's text (`target` a page id) or of
 * the text on no page (`target` null), after a line break when that text is
 * not empty and does not end with a break, creating the page's break in the
 * witness order where it has none. The items' own segment starts stand as
 * they are; the caller repairs membership when it must.
 */
export function insertIntoPage(
  stream: Stream,
  items: Item[],
  target: Id | null,
  options: MoveToPageOptions,
): Op[] {
  if (items.length === 0) return [];
  const makeId = options.ids ?? newId;
  const ops: Op[] = [];
  let current = stream;
  const push = (op: Op) => {
    current = applyOp(current, op).stream;
    ops.push(op);
  };
  if (target !== null && pageBreakIndex(current, target) < 0) {
    if (!options.pageOrder.includes(target))
      throw new StreamError(`no page ${target}`, 'missing', [target]);
    const brk: Break = { kind: 'break', id: makeId(), type: 'page', pageId: target };
    push({ t: 'insert', after: pageBreakPlace(current, target, options.pageOrder), items: [brk] });
  }
  const bounds = stretchBounds(current, target)!;
  const last = stretchEnd(current, bounds.opener, bounds.end);
  const after: Id | null = last
    ? last.id
    : bounds.opener >= 0
      ? current.items[bounds.opener]!.id
      : null;
  const adding =
    last && !isBreak(last) && !isBreak(items[0])
      ? [{ kind: 'break', id: makeId(), type: 'line' } as Break, ...items]
      : items;
  push({ t: 'insert', after, items: adding });
  return ops;
}

/** The page ids named by page breaks, in stream order. */
export function pagesWithText(stream: Stream): Id[] {
  return stream.items.filter(isPageBreakItem).flatMap((item) => (item.pageId ? [item.pageId] : []));
}

/** Moves that turn the order `current` into `target` (the same ids). */
function reorderOps(stream: Stream, target: Id[]): { ops: Op[]; stream: Stream } {
  let cur = stream.items.map((item) => item.id);
  let s = stream;
  const ops: Op[] = [];
  for (let i = 0; i < target.length; i++) {
    if (cur[i] === target[i]) continue;
    const j = cur.indexOf(target[i]!, i);
    let len = 1;
    while (j + len < cur.length && i + len < target.length && cur[j + len] === target[i + len])
      len++;
    const op: Op = {
      t: 'move',
      ids: cur.slice(j, j + len),
      after: i === 0 ? null : target[i - 1]!,
    };
    s = applyOp(s, op).stream;
    cur = s.items.map((item) => item.id);
    ops.push(op);
  }
  return { ops, stream: s };
}

/**
 * Whether a stream keeps the page invariants of `conformPages` for a witness
 * whose pages are `pageOrder`: every page break names a page of the witness,
 * each page once, in the witness's order, with no label. Where it does,
 * `conformPages` has nothing to do; this finds that out in one pass over the
 * page breaks, which is worth asking before it on a long text.
 */
export function isConformed(stream: Stream, pageOrder: readonly Id[]): boolean {
  const rank = new Map(pageOrder.map((id, i) => [id, i] as const));
  let last = -1;
  for (const item of stream.items) {
    if (!isPageBreakItem(item)) continue;
    if (item.label !== undefined) return false;
    const at = item.pageId ? rank.get(item.pageId) : undefined;
    if (at === undefined || at <= last) return false;
    last = at;
  }
  return true;
}

/**
 * The ops that make a stream keep a transcript's page invariants for a
 * witness whose pages are `pageOrder`, and none for a stream that keeps them:
 *
 * 1. a page break naming no page, or a page not in `pageOrder`, is removed
 *    and its items go to the end of the text on no page;
 * 2. a second break naming a page already named is removed and its items go
 *    to the end of that page's text;
 * 3. the pages' texts are put in the order of `pageOrder`;
 * 4. a `label` on a page break is removed.
 *
 * Text appended to a non-empty stretch that does not end with a break is
 * preceded by a new line break. Every word keeps its segment.
 */
export function conformPages(
  stream: Stream,
  pageOrder: readonly Id[],
  ids: () => Id = newId,
): Op[] {
  const known = new Set(pageOrder);
  const unplaced: Item[] = [];
  interface Block {
    brk: Break;
    items: Item[];
  }
  const blocks: Block[] = [];
  for (const item of stream.items) {
    if (isPageBreakItem(item)) blocks.push({ brk: item, items: [] });
    else if (blocks.length > 0) blocks[blocks.length - 1]!.items.push(item);
    else unplaced.push(item);
  }
  const kept = new Map<Id, Block>();
  const removed: Id[] = [];
  const toUnplaced: Item[][] = [];
  const toPage = new Map<Id, Item[][]>();
  for (const block of blocks) {
    const pageId = block.brk.pageId;
    if (!pageId || !known.has(pageId)) {
      removed.push(block.brk.id);
      toUnplaced.push(block.items);
    } else if (kept.has(pageId)) {
      removed.push(block.brk.id);
      toPage.set(pageId, [...(toPage.get(pageId) ?? []), block.items]);
    } else kept.set(pageId, block);
  }

  // The target order, with the line breaks it needs.
  const target: Item[] = [];
  const created: { brk: Break; after: Id }[] = [];
  const append = (stretch: Item[], more: Item[]) => {
    if (more.length === 0) return;
    const end = stretch[stretch.length - 1];
    if (end && !isBreak(end)) {
      const brk: Break = { kind: 'break', id: ids(), type: 'line' };
      created.push({ brk, after: end.id });
      stretch.push(brk);
    }
    stretch.push(...more);
  };
  const unplacedStretch = [...unplaced];
  for (const more of toUnplaced) append(unplacedStretch, more);
  target.push(...unplacedStretch);
  for (const pageId of pageOrder) {
    const block = kept.get(pageId);
    if (!block) continue;
    const stretch = [...block.items];
    for (const more of toPage.get(pageId) ?? []) append(stretch, more);
    target.push(block.brk, ...stretch);
  }

  const ops: Op[] = [];
  let current = stream;
  const push = (op: Op) => {
    current = applyOp(current, op).stream;
    ops.push(op);
  };
  if (removed.length > 0) push({ t: 'delete', ids: removed });
  for (const block of kept.values()) {
    if (block.brk.label !== undefined)
      push({ t: 'set', id: block.brk.id, fields: { label: null } });
  }
  for (const { brk, after } of created) push({ t: 'insert', after, items: [brk] });
  const reordered = reorderOps(
    current,
    target.map((item) => item.id),
  );
  ops.push(...reordered.ops);
  current = reordered.stream;
  return [...ops, ...repairSegmentStarts(stream, current)];
}
