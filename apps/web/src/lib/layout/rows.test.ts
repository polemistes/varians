import { describe, expect, it } from 'vitest';
import { heldRow, offsetsOf, rowAt, rowsInView, scrollToRow } from './rows.ts';

// Five rows of 10, 20, 30, 40 and 50.
const offsets = offsetsOf(5, (i) => (i + 1) * 10);
const none = offsetsOf(0, () => 10);

describe('the rows of a long list', () => {
  it('begin where the ones before them end', () => {
    expect([...offsets]).toEqual([0, 10, 30, 60, 100, 150]);
    expect([...none]).toEqual([0]);
  });

  it('are found by their height in the list', () => {
    expect([0, 9, 10, 29, 30, 99, 100, 149, 150, 900].map((y) => rowAt(offsets, y))).toEqual([
      0, 0, 1, 1, 2, 3, 4, 4, 4, 4,
    ]);
    expect(rowAt(offsets, -5)).toBe(0);
    expect(rowAt(none, 0)).toBe(-1);
  });

  it('are drawn where they show, with some to spare', () => {
    expect(rowsInView(offsets, 0, 25)).toEqual([0, 2]);
    expect(rowsInView(offsets, 35, 30)).toEqual([2, 4]);
    expect(rowsInView(offsets, 35, 30, 20)).toEqual([1, 4]);
    expect(rowsInView(offsets, 900, 30)).toEqual([4, 5]);
    expect(rowsInView(none, 0, 100)).toEqual([0, 0]);
  });

  it('are brought into view by no more than is needed', () => {
    expect(scrollToRow(offsets, 1, 0, 40)).toBe(0);
    expect(scrollToRow(offsets, 3, 0, 60)).toBe(40);
    expect(scrollToRow(offsets, 0, 35, 40)).toBe(0);
    // Higher than the view: its beginning.
    expect(scrollToRow(offsets, 4, 0, 30)).toBe(100);
  });

  it('hold the view where it was when others go or come', () => {
    const keys = ['a', 'b', 'c', 'd', 'e'];
    const now = (left: string[]) => new Map(left.map((key, i) => [key, i] as const));
    // The view begins in c, 5 below where it begins.
    expect(heldRow(keys, offsets, 35, now(['c', 'd', 'e']))).toEqual({ index: 0, below: -5 });
    expect(heldRow(keys, offsets, 35, now(['a', 'e']))).toEqual({ index: 1, below: 0 });
    expect(heldRow(keys, offsets, 35, now(['a', 'b']))).toBeNull();
    expect(heldRow([], none, 0, now(['a']))).toBeNull();
  });
});
