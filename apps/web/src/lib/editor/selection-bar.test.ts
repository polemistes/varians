import { describe, expect, it } from 'vitest';
import { selectionBarAt } from './selection-bar.ts';

const pane = { top: 100, bottom: 500, left: 50, right: 650 };
const size = { width: 300, height: 30 };
const at = (top: number, bottom: number, left = 120) =>
  selectionBarAt({ top, bottom, left, right: left + 80 }, pane, size);

describe('selectionBarAt', () => {
  it('stands above the words, aligned with them', () => {
    expect(at(200, 220)).toEqual({ top: 166, left: 120 });
  });

  it('stands below them in the first line of the pane', () => {
    expect(at(104, 124)).toEqual({ top: 128, left: 120 });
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

  it('stands below a selection that begins above the pane, and over one that fills it', () => {
    expect(at(-300, 220)).toEqual({ top: 224, left: 120 });
    expect(at(-300, 900)).toEqual({ top: 104, left: 120 });
  });

  it('is not shown while the selection is out of sight', () => {
    expect(at(40, 60)).toBeNull();
    expect(at(520, 540)).toBeNull();
  });
});
