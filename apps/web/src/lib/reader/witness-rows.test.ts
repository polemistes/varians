import { describe, expect, it } from 'vitest';
import { runsOfSegment, type Item, type Stream } from '@varians/core';
import { witnessRows, type PlacedRun } from './witness-rows.ts';

/** A text from words: `/` a line break, `5:word` the first word of a segment, `(word)` an unassigned one. */
function textOf(source: string): Stream {
  return {
    items: source.split(' ').map((part, k): Item => {
      const id = `i${k}`;
      if (part === '/') return { kind: 'break', id, type: 'line' };
      const unassigned = /^\((.*)\)$/u.exec(part);
      if (unassigned) return { kind: 'token', id, form: unassigned[1]!, unassigned: true };
      const [, segmentId, form] = /^(?:(\d+):)?(.*)$/u.exec(part)!;
      return { kind: 'token', id, form: form!, ...(segmentId ? { segment: { segmentId } } : {}) };
    }),
  };
}

/** The rows in short: the segment and its words, `…` where other text of the witness stands before them. */
function rows(source: string, segmentIds: string[]): string[] {
  const text = textOf(source);
  const runsOf = (id: string): PlacedRun[] =>
    runsOfSegment(text, id).map(({ from, to }) => ({
      from,
      to,
      items: text.items.slice(from, to),
    }));
  return witnessRows(segmentIds, runsOf).map(
    ({ segmentId, parts }) =>
      `${segmentId}: ${
        parts
          .map(({ run, apart }) => {
            const words = run.items.flatMap((item) => (item.kind === 'token' ? [item.form] : []));
            return `${apart ? '… ' : ''}${words.join(' ')}`;
          })
          .join(' ') || '—'
      }`,
  );
}

describe('the rows of a witness', () => {
  it('stand in its own order, whatever the edition’s', () => {
    expect(rows('5:aa / 8:dd / 6:bb / 7:cc / 9:ee', ['5', '6', '7', '8', '9'])).toEqual([
      '5: aa',
      '8: dd',
      '6: bb',
      '7: cc',
      '9: ee',
    ]);
  });

  it('say where other text of the witness stands between them', () => {
    // 6 is not on screen, and 8 stands far from the others.
    expect(rows('5:aa / 6:bb / 7:cc / 9:ee / 8:dd', ['5', '7', '8'])).toEqual([
      '5: aa',
      '7: … cc',
      '8: … dd',
    ]);
  });

  it('give a verse that stands in two places a row at each, and one row where nothing of the others is between', () => {
    expect(rows('5:aa / 6:bb / 5:cc', ['5', '6'])).toEqual(['5: aa', '6: bb', '5: cc']);
    expect(rows('5:aa / 6:bb / 5:cc', ['5'])).toEqual(['5: aa … cc']);
  });

  it('keep a verse the witness does not have after the one before it in the edition', () => {
    expect(rows('5:aa / 8:dd / 6:bb', ['4', '5', '6', '7', '8'])).toEqual([
      '4: —',
      '5: aa',
      '8: dd',
      '6: bb',
      '7: —',
    ]);
    expect(rows('9:zz', ['1', '2'])).toEqual(['1: —', '2: —']);
  });

  it('give a name that opens a line to the verse of the line', () => {
    expect(rows('5:aa / (λυ) 6:bb (κα) cc / 7:dd', ['5', '6', '7'])).toEqual([
      '5: aa',
      '6: λυ bb κα cc',
      '7: dd',
    ]);
    // Inside a line it stays where it is, and so it does where the next verse is not on screen.
    expect(rows('5:aa (λυ) 6:bb', ['5', '6'])).toEqual(['5: aa λυ', '6: bb']);
    expect(rows('5:aa / (λυ) 6:bb', ['5'])).toEqual(['5: aa λυ']);
  });
});
