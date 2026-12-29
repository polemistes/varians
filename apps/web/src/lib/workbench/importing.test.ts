import { describe, expect, it } from 'vitest';
import {
  fromText,
  sequentialIds,
  type Item,
  type Scheme,
  type Stream,
  type Token,
} from '@varians/core';
import { firstImported, keepWithLines, labelsThere, proposeFirstLabel } from './importing.ts';
import { UNPLACED } from './pages.ts';
import type { SegmentInfo } from './segments.ts';

const verse: Scheme = {
  levels: [{ key: 'line', label: 'Line', type: 'number', separator: '' }],
};
const books: Scheme = {
  levels: [
    { key: 'book', label: 'Book', type: 'number', separator: '' },
    { key: 'line', label: 'Line', type: 'number', separator: '.' },
  ],
};
const segments: Record<string, SegmentInfo> = {};
for (let n = 1; n <= 200; n++) segments[`l${n}`] = { label: String(n), workId: 'lys' };
segments.s1 = { label: '1', workId: 'scholia' };
segments.b8 = { label: '2.8', workId: 'iliad' };

const pageOrder = ['p1', 'p2', 'p3'];
const newIds = sequentialIds('w');

/** Pages of text, each word the segment it begins. */
function text(...pages: [string | null, string[]][]): Stream {
  const items: Item[] = [];
  for (const [page, starts] of pages) {
    if (page) items.push({ kind: 'break', id: newIds(), type: 'page', pageId: page });
    for (const segmentId of starts) {
      const [token] = fromText('x', { ids: newIds }).items as [Token];
      items.push({ ...token, segment: { segmentId } });
    }
  }
  return { items };
}

describe('proposeFirstLabel', () => {
  const propose = (
    stream: Stream,
    place: string,
    { replace = false, workId = 'lys', scheme = verse as Scheme | null } = {},
  ) =>
    proposeFirstLabel(stream, { place, replace, pageOrder }, workId, segments, scheme ?? undefined);

  it('is the first of the work in an empty transcript, where its numbers have one level', () => {
    expect(propose({ items: [] }, UNPLACED)).toBe('1');
    expect(propose({ items: [] }, UNPLACED, { scheme: books })).toBe('');
    expect(propose({ items: [] }, UNPLACED, { scheme: null })).toBe('');
  });

  it('goes on after the last label before the place', () => {
    const stream = text(['p1', ['l1', 'l30']], ['p3', ['l100']]);
    expect(propose(stream, 'p1')).toBe('31');
    expect(propose(stream, 'p2')).toBe('31');
    expect(propose(stream, 'p3')).toBe('101');
  });

  it('goes on in Staging after what is there, else after the last of the transcript', () => {
    expect(propose(text(['p1', ['l61']]), UNPLACED)).toBe('62');
    expect(propose(text([null, ['l10']], ['p1', ['l61']]), UNPLACED)).toBe('11');
  });

  it('looks for labels of the work alone, and at none that will be replaced', () => {
    const stream = text(['p1', ['l61', 's1']]);
    expect(propose(stream, 'p1')).toBe('62');
    expect(propose(stream, 'p1', { workId: 'other' })).toBe('1');
    expect(propose(stream, 'p1', { replace: true })).toBe('1');
    const iliad = text(['p1', ['b8']]);
    expect(propose(iliad, 'p1', { workId: 'iliad', scheme: books })).toBe('2.9');
  });
});

describe('labelsThere', () => {
  it('gives the labels the transcript has as runs', () => {
    const stream = text(['p1', ['l1', 'l2', 'l3', 'l7', 's1']]);
    const labels = ['1', '2', '3', '4', '5', '6', '7', '8'];
    expect(labelsThere(labels, stream, 'lys', segments)).toEqual([
      { first: '1', last: '3' },
      { first: '7', last: '7' },
    ]);
    expect(labelsThere(labels, stream, 'scholia', segments)).toEqual([{ first: '1', last: '1' }]);
    expect(labelsThere(['100'], stream, 'lys', segments)).toEqual([]);
  });
});

describe('firstImported', () => {
  const add = (stream: Stream, ...pages: [string | null, string[]][]): Stream => ({
    items: [...stream.items, ...text(...pages).items],
  });

  it('is in Staging where the text went there', () => {
    const before = text([null, ['l1']]);
    const after = add(before, [null, ['l2', 'l3']]);
    expect(firstImported(before, after)).toEqual({ id: after.items[1]!.id, view: UNPLACED });
  });

  it('is on the first page the file filled, also where some of it is in Staging', () => {
    const after = text([null, ['l1']], ['p2', ['l2']], ['p3', ['l3']]);
    expect(firstImported({ items: [] }, after)).toEqual({ id: after.items[2]!.id, view: 'p2' });
  });

  it('is none where nothing came', () => {
    const stream = text(['p1', ['l1']]);
    expect(firstImported(stream, stream)).toBeNull();
  });
});

describe('keepWithLines', () => {
  const said = new Map([
    [1, true],
    [4, false],
  ]);

  it('keeps what was said with its line when another is taken out or put in', () => {
    expect(keepWithLines(said, 'a\nb\nc\nd\ne', 'a\nb\nd\ne')).toEqual(
      new Map([
        [1, true],
        [3, false],
      ]),
    );
    expect(keepWithLines(said, 'a\nb\nc\nd\ne', 'x\na\nb\nc\nd\ne')).toEqual(
      new Map([
        [2, true],
        [5, false],
      ]),
    );
  });

  it('forgets it with the line, and with the text', () => {
    expect(keepWithLines(said, 'a\nb\nc\nd\ne', 'a\nB\nc\nd\ne')).toEqual(new Map([[4, false]]));
    expect(keepWithLines(said, 'a\nb\nc\nd\ne', '')).toEqual(new Map());
  });
});
