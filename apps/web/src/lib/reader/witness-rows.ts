/**
 * The text of a witness for the segments on screen, as rows in the order the
 * witness has it, which need not be the edition's: what the editor's witness
 * pane and the reader's Witnesses panel show. Pure.
 */
import { isUnassigned, type Item } from '@varians/core';

/** A run of one segment in a witness: its items, and where they stand in the witness's text. */
export interface PlacedRun {
  items: Item[];
  /** The place of its first item among the items of the whole text, and that after its last. */
  from: number;
  to: number;
}

export interface WitnessRow<R extends PlacedRun> {
  key: string;
  segmentId: string;
  /** The parts of the segment that stand here; none where the witness does not have it. */
  parts: {
    run: R;
    /** Other text of the witness stands between this part and what is shown before it. */
    apart: boolean;
  }[];
}

/**
 * The rows of some segments, given in the edition's order. A segment the
 * witness has in several places has a row at each. One it does not have
 * stands after the segment before it in the edition. An unassigned word that
 * opens the line a segment begins on (the name of a speaker) stands with that
 * segment, as it does in the witness and in the workbench's margin, and not at
 * the end of the segment before.
 */
export function witnessRows<R extends PlacedRun>(
  segmentIds: readonly string[],
  runsOf: (segmentId: string) => readonly R[] | undefined,
): WitnessRow<R>[] {
  const ids = [...new Set(segmentIds)];
  const placed = ids
    .flatMap((segmentId) => (runsOf(segmentId) ?? []).map((run) => ({ segmentId, run })))
    .sort((a, b) => a.run.from - b.run.from);
  const rows: WitnessRow<R>[] = [];
  placed.forEach(({ segmentId, run }, k) => {
    const before = placed[k - 1];
    const apart = before !== undefined && before.run.to !== run.from;
    const next = placed[k + 1];
    const own = opening(before && !apart ? before.run : undefined).concat(run.items);
    const left = next && next.run.from === run.to ? opening(run).length : 0;
    const part = { run: { ...run, items: left ? own.slice(0, -left) : own }, apart };
    const last = rows[rows.length - 1];
    if (last?.segmentId === segmentId) last.parts.push(part);
    else rows.push({ key: `${segmentId}:${run.from}`, segmentId, parts: [part] });
  });
  ids.forEach((segmentId, k) => {
    if (rows.some((row) => row.segmentId === segmentId)) return;
    const before = k === 0 ? -1 : rows.findLastIndex((row) => row.segmentId === ids[k - 1]);
    rows.splice(before + 1, 0, { key: segmentId, segmentId, parts: [] });
  });
  return rows;
}

/** The unassigned words at the end of a run that open the line what follows it begins on. */
function opening(run: PlacedRun | undefined): Item[] {
  if (!run) return [];
  const line = run.items.findLastIndex((item) => item.kind === 'break') + 1;
  const words = run.items.slice(line);
  return line > 0 && words.length > 0 && words.every(isUnassigned) ? words : [];
}
