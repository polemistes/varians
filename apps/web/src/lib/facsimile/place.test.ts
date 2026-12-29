import { afterEach, describe, expect, it, vi } from 'vitest';
import { placeFor, placeMemory, placeOf, type KeptPlace } from './place.ts';

const kept: KeptPlace = { image: 'a', whole: false, left: 0.1, top: 0.8, width: 0.6 };

describe('placeOf', () => {
  it('measures by the width of the page', () => {
    expect(placeOf({ x: 0.1, y: 0.8, width: 0.6, height: 0.5 }, 1.4)).toEqual({
      whole: false,
      left: 0.1,
      top: 0.8,
      width: 0.6,
    });
  });

  it('knows a page that is wholly in view, with room beside it or none', () => {
    expect(placeOf({ x: -0.4, y: 0, width: 1.8, height: 1.4 }, 1.4).whole).toBe(true);
    expect(placeOf({ x: 0, y: -0.2, width: 1, height: 1.8 }, 1.4).whole).toBe(true);
    expect(placeOf({ x: 0, y: 0, width: 1, height: 0.9 }, 1.4).whole).toBe(false);
  });
});

describe('placeFor', () => {
  it('shows the same image as it was left', () => {
    expect(placeFor('a', kept)).toEqual({ whole: false, left: 0.1, top: 0.8, width: 0.6 });
  });

  it('shows another at the same magnification, from its top', () => {
    expect(placeFor('b', kept)).toEqual({ whole: false, left: 0.1, top: 0, width: 0.6 });
  });

  it('shows the whole of a page at first, and after a whole page', () => {
    expect(placeFor('a', null)).toBeNull();
    expect(placeFor('b', { ...kept, whole: true })).toBeNull();
    expect(placeFor('a', { ...kept, whole: true })).toBeNull();
  });
});

describe('placeMemory', () => {
  afterEach(() => vi.unstubAllGlobals());

  function storage(initial: Record<string, string> = {}) {
    const held = { ...initial };
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => held[key] ?? null,
      setItem: (key: string, value: string) => (held[key] = value),
    });
    return held;
  }

  it('is the screen’s own without a key', () => {
    const held = storage();
    const memory = placeMemory();
    expect(memory.get()).toBeNull();
    memory.set(kept);
    expect(memory.get()).toEqual(kept);
    expect(held).toEqual({});
  });

  it('lasts in the browser under a key', () => {
    storage();
    placeMemory('k').set(kept);
    expect(placeMemory('k').get()).toEqual(kept);
    expect(placeMemory('other').get()).toBeNull();
  });

  it('passes over what it cannot read', () => {
    storage({ k: '{"image":"a"}', l: 'nonsense' });
    expect(placeMemory('k').get()).toBeNull();
    expect(placeMemory('l').get()).toBeNull();
  });
});
