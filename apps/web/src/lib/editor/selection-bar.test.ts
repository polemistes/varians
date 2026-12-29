import { describe, expect, it } from 'vitest';
import { letsThrough, selectionBarAt } from './selection-bar.ts';

const pane = { top: 100, bottom: 500, left: 50, right: 650 };
const size = { width: 300, height: 30 };
const at = (top: number, bottom: number, left = 120) =>
  selectionBarAt({ top, bottom, left, right: left + 80 }, pane, size);

describe('selectionBarAt', () => {
  it('stands above the words, aligned with them', () => {
    expect(at(200, 220)).toEqual({ top: 166, left: 120 });
  });

  it('stands over the head of the pane where the words are in the first line in sight', () => {
    expect(at(104, 124)).toEqual({ top: 70, left: 120 });
  });

  it('stays within the pane sideways', () => {
    expect(at(200, 220, 560)?.left).toBe(342);
    expect(at(200, 220, 20)?.left).toBe(58);
    expect(
      selectionBarAt({ top: 200, bottom: 220, left: 300, right: 320 }, pane, {
        width: 900,
        height: 30,
      })?.left,
    ).toBe(58);
  });

  it('stands at the top of the pane over a selection that begins above it, whether or not it ends in sight', () => {
    expect(at(-300, 220)).toEqual({ top: 104, left: 120 });
    expect(at(-300, 900)).toEqual({ top: 104, left: 120 });
  });

  it('never reaches below the selection, wherever that stands', () => {
    for (let top = -400; top < 500; top += 7)
      for (const height of [20, 30, 45, 90, 400, 900]) {
        const found = at(top, top + height);
        if (found) expect(found.top + size.height).toBeLessThanOrEqual(top + height);
      }
  });

  it('is not shown while the selection is out of sight', () => {
    expect(at(40, 60)).toBeNull();
    expect(at(520, 540)).toBeNull();
  });
});

describe('letsThrough', () => {
  const place = { top: 166, left: 120 };

  it('is longer where the pointer was already, which may be in the middle of a double-click', () => {
    const elsewhere = letsThrough(place, size, { x: 130, y: 210 });
    const there = letsThrough(place, size, { x: 130, y: 180 });
    expect(elsewhere).toBeGreaterThanOrEqual(250);
    expect(there).toBeGreaterThanOrEqual(500);
  });
});
