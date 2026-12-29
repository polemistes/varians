import { describe, expect, it } from 'vitest';
import { layoutLines, runOn, type Item, type Stream } from '@varians/core';
import {
  absentRanges,
  formatRanges,
  inlineStarts,
  lineLabels,
  proseTokens,
  resolveFocus,
  segmentOfItems,
  segmentsByLine,
  segmentsInOrder,
} from './lines';

let next = 0;
const id = () => `i${next++}`;

/** A verse text: one line per label, each line a segment. */
function verse(labels: string[]): Stream {
  const items: Item[] = [];
  labels.forEach((label, k) => {
    if (k > 0) items.push({ kind: 'break', id: id(), type: 'line' });
    items.push({ kind: 'token', id: id(), form: `w${label}`, segment: { segmentId: `s${label}` } });
    items.push({ kind: 'token', id: id(), form: 'καί' });
  });
  return { items };
}

const labelOf = (segmentId: string) => segmentId.slice(1);

describe('segmentsInOrder', () => {
  it('gives the segments in the order of the text, each where its text first begins', () => {
    const stream = verse(['1.1', '1.2', '1.4', '1.3', '1.1']);
    stream.items.unshift(
      { kind: 'object', id: id(), type: 'paratext', attrs: { type: 'head' }, text: 'Α' },
      { kind: 'break', id: id(), type: 'line' },
    );
    const lines = layoutLines(stream, labelOf, { numberEvery: 5 });
    expect(segmentsInOrder(lines)).toEqual(['s1.1', 's1.2', 's1.4', 's1.3']);
  });

  it('gives the segments that begin on one line of prose', () => {
    const items: Item[] = [
      { kind: 'token', id: 'a', form: 'Ὅτι', segment: { segmentId: 's17a' } },
      { kind: 'token', id: 'b', form: 'μέν' },
      { kind: 'break', id: id(), type: 'paragraph' },
      { kind: 'token', id: 'c', form: 'ὑμεῖς' },
      { kind: 'break', id: id(), type: 'paragraph' },
      { kind: 'token', id: 'd', form: 'ὦ', segment: { segmentId: 's17b' } },
      { kind: 'token', id: 'e', form: 'ἄνδρες', segment: { segmentId: 's17c' } },
      { kind: 'break', id: id(), type: 'paragraph' },
      { kind: 'token', id: 'f', form: 'πεπόνθατε', segment: { segmentId: 's17d' } },
    ];
    const lines = layoutLines({ items }, labelOf, { numberEvery: 1, lineation: 'prose' });
    expect(segmentsInOrder(lines)).toEqual(['s17a', 's17b', 's17c', 's17d']);
    expect(segmentsByLine(lines)).toEqual([['s17a'], ['s17a'], ['s17b', 's17c'], ['s17d']]);
  });
});

describe('verse and prose in one text', () => {
  /** A prose paragraph of two lines, three lines of verse, and prose again. */
  function mixed() {
    const items: Item[] = [
      { kind: 'token', id: 'a', form: 'α', segment: { segmentId: 's1' } },
      { kind: 'break', id: 'l1', type: 'line' },
      { kind: 'token', id: 'b', form: 'β', segment: { segmentId: 's2' } },
      { kind: 'break', id: 'p1', type: 'paragraph', lineation: 'verse' },
      { kind: 'token', id: 'c', form: 'γ', segment: { segmentId: 's3' } },
      { kind: 'break', id: 'l2', type: 'line' },
      { kind: 'token', id: 'd', form: 'δ', segment: { segmentId: 's4' } },
      { kind: 'break', id: 'l3', type: 'line' },
      { kind: 'token', id: 'e', form: 'ε', segment: { segmentId: 's5' } },
      { kind: 'break', id: 'p2', type: 'paragraph', lineation: 'prose' },
      { kind: 'token', id: 'f', form: 'ζ', segment: { segmentId: 's6' } },
      { kind: 'token', id: 'g', form: 'η', segment: { segmentId: 's7' } },
    ];
    const stream = { items };
    return {
      stream,
      lines: runOn(stream, layoutLines(stream, labelOf, { numberEvery: 5, lineation: 'prose' })),
    };
  }

  it("runs a prose paragraph on and goes by each paragraph's kind", () => {
    const { lines } = mixed();
    expect(lines.map((l) => l.lineation)).toEqual(['prose', 'verse', 'verse', 'verse', 'prose']);
    expect(segmentsInOrder(lines)).toEqual(['s1', 's2', 's3', 's4', 's5', 's6', 's7']);
  });

  it('labels a prose paragraph where each segment begins, and verse as the convention says', () => {
    const { lines } = mixed();
    const of = Object.fromEntries(['1', '2', '3', '4', '5', '6', '7'].map((l) => [`s${l}`, l]));
    expect(lineLabels(lines, of, 'edition')).toEqual(['1', null, null, '5', '6']);
    expect([...inlineStarts(lines, of, false)]).toEqual([
      ['b', '2'],
      ['g', '7'],
    ]);
    expect([...inlineStarts(lines, of, true)]).toEqual([
      ['b', '2'],
      ['g', '7'],
    ]);
  });

  it('knows the words that stand in prose, line breaks inside it notwithstanding', () => {
    const { lines } = mixed();
    expect([...proseTokens(lines)].sort()).toEqual(['a', 'b', 'f', 'g']);
  });
});

describe('lines and segments', () => {
  it('knows the segment of every item and of every line', () => {
    const items: Item[] = [
      { kind: 'token', id: 'x', form: 'ἀρχή' },
      { kind: 'token', id: 'a', form: 'α', segment: { segmentId: 's1' } },
      { kind: 'break', id: 'br', type: 'line' },
      { kind: 'token', id: 'b', form: 'β' },
      { kind: 'token', id: 'c', form: 'γ', segment: { segmentId: 's2' } },
    ];
    const lines = layoutLines({ items }, labelOf, { numberEvery: 1 });
    const of = segmentOfItems(lines);
    expect(of.get('x')).toBeNull();
    expect(of.get('a')).toBe('s1');
    expect(of.get('b')).toBe('s1');
    expect(of.get('c')).toBe('s2');
    expect(segmentsByLine(lines)).toEqual([['s1'], ['s1', 's2']]);
  });

  it('finds the segments that begin within a line', () => {
    const items: Item[] = [
      { kind: 'token', id: 'a', form: 'α', segment: { segmentId: 's1' } },
      { kind: 'token', id: 'b', form: 'β', segment: { segmentId: 's2' } },
      { kind: 'break', id: 'br', type: 'paragraph' },
      { kind: 'token', id: 'c', form: 'γ', segment: { segmentId: 's3' } },
    ];
    const lines = layoutLines({ items }, labelOf, { numberEvery: 1 });
    expect([...inlineStarts(lines, { s1: '17a', s2: '17b', s3: '17c' }, true)]).toEqual([
      ['b', '17b'],
    ]);
  });

  it('labels lines as the edition sets them, or every line where a segment begins', () => {
    const lines = layoutLines(verse(['1.1', '1.2', '1.3', '1.4', '1.5', '1.6']), labelOf, {
      numberEvery: 5,
    });
    const of = Object.fromEntries(
      ['1.1', '1.2', '1.3', '1.4', '1.5', '1.6'].map((l) => [`s${l}`, l]),
    );
    expect(lineLabels(lines, of, 'edition')).toEqual(['1.1', null, null, null, '1.5', null]);
    expect(lineLabels(lines, of, 'every')).toEqual(['1.1', '1.2', '1.3', '1.4', '1.5', '1.6']);
  });
});

describe('resolveFocus', () => {
  const labels = { s1: '1.5', s2: '1.10' };
  it('finds a segment by its label, or by its id', () => {
    expect(resolveFocus(labels, '1.5')).toEqual({ segmentId: 's1', label: '1.5' });
    expect(resolveFocus(labels, 's2')).toEqual({ segmentId: 's2', label: '1.10' });
  });
  it('says which label is missing, and nothing when none is asked for', () => {
    expect(resolveFocus(labels, '1.611')).toEqual({ missing: '1.611' });
    expect(resolveFocus(labels, undefined)).toBeNull();
    expect(resolveFocus(labels, '')).toBeNull();
  });
});

describe('absentRanges', () => {
  it('runs consecutive segments a witness lacks together', () => {
    const order = [
      { label: '1.1', absent: [] },
      { label: '1.2', absent: ['C'] },
      { label: '1.3', absent: ['B', 'C'] },
      { label: '1.4', absent: [] },
      { label: '1.5', absent: ['C'] },
    ];
    expect(absentRanges(order, 'C')).toEqual([
      ['1.2', '1.3'],
      ['1.5', '1.5'],
    ]);
    expect(formatRanges(absentRanges(order, 'C'))).toBe('1.2–1.3, 1.5');
    expect(absentRanges(order, 'A')).toEqual([]);
  });
});
