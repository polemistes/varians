import { describe, expect, it } from 'vitest';
import { framesAround, inView, LARGEST, viewOf } from './frames.ts';

const image = { width: 1000, height: 2000 };
/** A box in pixels of the image. */
const box = (x: number, y: number, w: number, h: number, rotate?: number) => ({
  rect: { x: x / 1000, y: y / 2000, w: w / 1000, h: h / 2000 },
  ...(rotate ? { rotate } : {}),
});

describe('framesAround', () => {
  it('draws one frame around words side by side, and one for each line and each word apart', () => {
    const frames = framesAround(
      [box(200, 100, 80, 20), box(100, 102, 95, 20), box(100, 140, 60, 20), box(500, 100, 50, 20)],
      image,
    );
    expect(frames.map(({ x, y, w, h }) => [x, y, w, h].map(Math.round))).toEqual([
      [100, 100, 180, 22],
      [100, 140, 60, 20],
      [500, 100, 50, 20],
    ]);
  });

  it('turns with a word on a sloping line, and leaves out a zone without a shape', () => {
    expect(framesAround([box(100, 100, 80, 20, 3), {}], image)).toHaveLength(1);
    expect(framesAround([box(100, 100, 80, 20, 3)], image)[0]!.rotate).toBe(3);
  });
});

describe('viewOf', () => {
  const zones = [box(300, 1000, 100, 25), box(405, 1000, 200, 25)];

  it('has all the words in view with some of the line around them, in a view of any shape', () => {
    for (const view of [
      { width: 380, height: 720 },
      { width: 380, height: 130 },
      { width: 900, height: 200 },
      { width: 200, height: 160 },
    ]) {
      const shown = viewOf(zones, image, view)!;
      expect(shown.w / shown.h).toBeCloseTo(view.width / view.height, 5);
      expect(shown.x).toBeLessThanOrEqual(300 - 50 + 0.01);
      expect(shown.x + shown.w).toBeGreaterThanOrEqual(605 + 50 - 0.01);
      expect(shown.y).toBeLessThanOrEqual(1000 - 37);
      expect(shown.y + shown.h).toBeGreaterThanOrEqual(1025 + 37);
      expect(inView(zones, image, shown)).toBe(true);
    }
  });

  it('is never larger than the scan is worth', () => {
    const shown = viewOf([box(300, 1000, 30, 20)], image, { width: 900, height: 600 })!;
    expect(900 / shown.w).toBeCloseTo(LARGEST, 5);
  });

  it('stays on the page where the words stand at its edge, and centres a page smaller than the view', () => {
    const corner = viewOf([box(5, 5, 60, 20)], image, { width: 380, height: 700 })!;
    expect([corner.x, corner.y]).toEqual([0, 0]);
    const wide = viewOf([box(300, 1000, 30, 20)], image, { width: 3000, height: 600 })!;
    expect(wide.x).toBeCloseTo((1000 - wide.w) / 2, 5);
  });

  it('keeps the size of the image where it is given, from the first word on where they do not fit', () => {
    const kept = viewOf(zones, image, { width: 380, height: 700 }, 0.5)!;
    expect(kept.w).toBe(760);
    expect(inView(zones, image, kept)).toBe(true);
    const near = viewOf(zones, image, { width: 380, height: 700 }, 4)!;
    expect(near.w).toBe(95);
    expect(near.x).toBeLessThan(300);
    expect(near.x).toBeGreaterThan(270);
  });

  it('is nothing where nothing is lit', () => {
    expect(viewOf([], image, { width: 380, height: 700 })).toBeNull();
  });
});
