/**
 * The shape of the reading page: the segments in the order of the text;
 * which of them stand on which line; the labels printed in the margin; the
 * segment a permalink asks for.
 */
import type { LayoutLine } from '@varians/core';

function firstStart(line: LayoutLine): string | null {
  return line.starts.find((s) => s.segmentId !== null)?.segmentId ?? null;
}

/** The segments in the order of the text, each where its text first begins. */
export function segmentsInOrder(lines: LayoutLine[]): string[] {
  const out = new Set<string>();
  for (const line of lines)
    for (const start of line.starts) if (start.segmentId !== null) out.add(start.segmentId);
  return [...out];
}

/** For each line, the segments whose words stand on it, in order: the one running on from before, then those that begin. */
export function segmentsByLine(lines: LayoutLine[]): string[][] {
  let current: string | null = null;
  return lines.map((line) => {
    const out: string[] = [];
    // A line's items stand at stream indexes from `line.from` on; breaks are not among them.
    const opensWithStart = line.starts[0]?.itemIndex === line.from;
    if (current !== null && !opensWithStart && line.items.length > 0) out.push(current);
    for (const start of line.starts) {
      current = start.segmentId;
      if (start.segmentId !== null && !out.includes(start.segmentId)) out.push(start.segmentId);
    }
    return out;
  });
}

/** The words of the paragraphs that are prose: where a variant over whole segments is marked on the words, in the text. */
export function proseTokens(lines: readonly LayoutLine[]): Set<string> {
  const out = new Set<string>();
  for (const line of lines)
    if (line.lineation === 'prose')
      for (const item of line.items) if (item.kind === 'token') out.add(item.id);
  return out;
}

/** The segment each item of the text belongs to, null where the text is unassigned. */
export function segmentOfItems(lines: LayoutLine[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  let current: string | null = null;
  for (const line of lines) {
    for (const item of line.items) {
      if ((item.kind === 'token' || item.kind === 'object') && item.segment)
        current = item.segment.segmentId;
      out.set(item.id, current);
    }
  }
  return out;
}

/**
 * The label printed beside each line: as the edition sets them, or every line
 * where a segment begins. A prose paragraph has the label of its first word
 * in the margin, and every other where its segment begins.
 */
export function lineLabels(
  lines: LayoutLine[],
  labelOf: Record<string, string>,
  mode: 'edition' | 'every',
): (string | null)[] {
  if (mode === 'edition') return lines.map((line) => line.label);
  return lines.map((line) => {
    if (line.lineation === 'prose') return line.label;
    const id = firstStart(line);
    return id === null ? line.label : (labelOf[id] ?? line.label);
  });
}

/**
 * Segments that begin within a line, after its first item: the item where each
 * begins, with its label. In a prose paragraph every segment is labelled where
 * it begins; in verse only when `verse` asks for it.
 */
export function inlineStarts(
  lines: LayoutLine[],
  labelOf: Record<string, string>,
  verse: boolean,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of lines) {
    if (line.lineation !== 'prose' && !verse) continue;
    for (const start of line.starts) {
      if (start.segmentId === null || start.itemIndex === line.from) continue;
      const item = line.items[start.itemIndex - line.from];
      if (item) map.set(item.id, labelOf[start.segmentId] ?? '');
    }
  }
  return map;
}

/** The segment a permalink names, by label (or by id), within the segments the edition has. */
export function resolveFocus(
  labelOf: Record<string, string>,
  param: string | undefined | null,
): { segmentId: string; label: string } | { missing: string } | null {
  if (!param) return null;
  const wanted = param.trim();
  for (const [segmentId, label] of Object.entries(labelOf))
    if (label === wanted) return { segmentId, label };
  if (labelOf[wanted] !== undefined) return { segmentId: wanted, label: labelOf[wanted]! };
  return { missing: wanted };
}

/**
 * Where a siglum is absent, as ranges of consecutive segments in the order
 * of the edition: `[['1.3', '1.3'], ['1.6', '1.8']]`.
 */
export function absentRanges(
  order: { label: string; absent: string[] }[],
  siglum: string,
): [string, string][] {
  const out: [string, string][] = [];
  let open: [string, string] | null = null;
  for (const segment of order) {
    if (segment.absent.includes(siglum)) {
      if (open) open[1] = segment.label;
      else {
        open = [segment.label, segment.label];
        out.push(open);
      }
    } else open = null;
  }
  return out;
}

/** Ranges as text: "1.3, 1.6–1.8". */
export function formatRanges(ranges: [string, string][]): string {
  return ranges.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(', ');
}
