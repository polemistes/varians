/**
 * What the import window says before a text is brought in (the first label it
 * proposes, the labels its lines will get, those the transcript has already),
 * and where the workbench goes afterwards. Pure.
 */

import {
  isBreak,
  nextLabel,
  segmentStartOf,
  type Id,
  type Scheme,
  type Stream,
} from '@varians/core';
import { UNPLACED } from './pages.ts';
import type { SegmentInfo } from './segments.ts';

export interface Arrival {
  /** Where the text will stand: at the end of a page's text, or of Staging. */
  place: string;
  /** It takes the place of the whole text. */
  replace: boolean;
  /** The witness's pages, in order. */
  pageOrder: readonly string[];
}

/** The index where the text of a place ends: of a page without a break, where it would be. */
function endOf(stream: Stream, { place, pageOrder }: Arrival): number {
  const items = stream.items;
  const at = place === UNPLACED ? -1 : pageOrder.indexOf(place);
  const end = items.findIndex(
    (item) =>
      isBreak(item) &&
      item.type === 'page' &&
      (at < 0 || pageOrder.indexOf(item.pageId ?? '') > at),
  );
  return end < 0 ? items.length : end;
}

/** The labels of a work that begin before `end`, in order. */
function labelsBefore(
  stream: Stream,
  end: number,
  segments: Record<string, SegmentInfo>,
  workId: string,
): string[] {
  return stream.items.slice(0, end).flatMap((item) => {
    const start = segmentStartOf(item);
    const info = start?.segmentId ? segments[start.segmentId] : undefined;
    return info?.workId === workId ? [info.label] : [];
  });
}

/**
 * The first label proposed for a text that is to be imported: the one after
 * the last label of the work before the place where it will stand. In Staging,
 * where nothing of the work stands yet, it goes on after the last label of the
 * transcript, since it is on its way to the pages after. Where there is no
 * label of the work before it, the first of the work, if its numbers have one
 * level; else none, since Varians cannot tell what the work begins with.
 */
export function proposeFirstLabel(
  stream: Stream,
  arrival: Arrival,
  workId: string,
  segments: Record<string, SegmentInfo>,
  scheme: Scheme | undefined,
): string {
  if (!scheme) return '';
  if (!arrival.replace) {
    const before = labelsBefore(stream, endOf(stream, arrival), segments, workId);
    if (before.length === 0 && arrival.place === UNPLACED)
      before.push(...labelsBefore(stream, stream.items.length, segments, workId));
    const last = before.at(-1);
    if (last !== undefined) return nextLabel(scheme, last) ?? '';
  }
  return scheme.levels.length === 1 && scheme.levels[0]!.type === 'number' ? '1' : '';
}

/** Labels that follow one another among those a text will get. */
export interface LabelRun {
  first: string;
  last: string;
}

/** Those of some labels, in order, that a transcript has already as segments of the work, run by run. */
export function labelsThere(
  labels: readonly string[],
  stream: Stream,
  workId: string,
  segments: Record<string, SegmentInfo>,
): LabelRun[] {
  const there = new Set(labelsBefore(stream, stream.items.length, segments, workId));
  const runs: LabelRun[] = [];
  let open = false;
  for (const label of labels) {
    if (!there.has(label)) open = false;
    else if (open) runs.at(-1)!.last = label;
    else {
      runs.push({ first: label, last: label });
      open = true;
    }
  }
  return runs;
}

/**
 * What was said of the lines of a text, by their places in it, after the text
 * was changed: the lines before the change and after it are the lines they
 * were, and of those that were changed nothing is known.
 */
export function keepWithLines<T>(
  said: ReadonlyMap<number, T>,
  before: string,
  after: string,
): ReadonlyMap<number, T> {
  if (said.size === 0 || before === after) return said;
  const [old, now] = [before.split('\n'), after.split('\n')];
  const most = Math.min(old.length, now.length);
  let head = 0;
  while (head < most && old[head] === now[head]) head++;
  let tail = 0;
  while (tail < most - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  const out = new Map<number, T>();
  for (const [line, value] of said) {
    if (line < head) out.set(line, value);
    else if (line >= old.length - tail) out.set(line + now.length - old.length, value);
  }
  return out;
}

/**
 * The first word or object that an import brought in, with the view it is in:
 * where the file named pages, on the first of those, else where it stands.
 * Null where nothing came.
 */
export function firstImported(before: Stream, after: Stream): { id: Id; view: string } | null {
  const known = new Set(before.items.map((item) => item.id));
  let view = UNPLACED;
  let staged: Id | null = null;
  for (const item of after.items) {
    if (isBreak(item)) {
      if (item.type === 'page') view = item.pageId ?? UNPLACED;
    } else if (!known.has(item.id)) {
      if (view !== UNPLACED) return { id: item.id, view };
      staged ??= item.id;
    }
  }
  return staged === null ? null : { id: staged, view: UNPLACED };
}
