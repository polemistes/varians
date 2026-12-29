import { describe, expect, it } from 'vitest';
import { countCanvases, readRange, shownOf } from './manifest';
import type { ManifestCanvasView } from './types';

const canvas = (label: string, extra: Partial<ManifestCanvasView> = {}): ManifestCanvasView => ({
  label,
  thumbnail: null,
  image: true,
  here: false,
  ...extra,
});

describe('a part of a manifest', () => {
  it('is shown by its first six canvases and its last six', () => {
    expect(shownOf(426, 473)).toEqual([426, 427, 428, 429, 430, 431, 468, 469, 470, 471, 472, 473]);
    expect(shownOf(3, 14)).toHaveLength(12);
    expect(shownOf(3, 5)).toEqual([3, 4, 5]);
    expect(shownOf(3, 3)).toEqual([3]);
    // The last before the first is no part.
    expect(shownOf(5, 3)).toEqual([]);
  });

  it('counts what is here already and which pages take an image', () => {
    const canvases = [
      canvas('1r'),
      canvas('1v', { here: true }),
      canvas('1r'),
      canvas('Plate', { image: false }),
      canvas('2r'),
    ];
    // One page 1r is without an image, so that one of the two canvases of that label is for it.
    expect(countCanvases(canvases, ['1r', 'Plate', '9v'])).toEqual({
      withImage: 4,
      present: 1,
      attachable: 1,
    });
    // Of a part without the first 1r, the second is.
    expect(countCanvases(canvases.slice(2), ['1r']).attachable).toBe(1);
    expect(countCanvases(canvases.slice(4), ['1r']).attachable).toBe(0);
  });

  it('is read from the form that asks for it', () => {
    const form = (fields: Record<string, string>) => {
      const data = new FormData();
      for (const [name, value] of Object.entries(fields)) data.set(name, value);
      return data;
    };
    expect(readRange(form({}))).toBeNull();
    expect(readRange(form({ from: '426', labels: '["211r","211v"]' }))).toEqual({
      from: 426,
      labels: ['211r', '211v'],
    });
    expect(readRange(form({ from: '0', labels: '["1r"]' }))).toEqual({ from: 0, labels: ['1r'] });
    for (const fields of [
      { from: '3' },
      { labels: '["1r"]' },
      { from: '', labels: '["1r"]' },
      { from: '-1', labels: '["1r"]' },
      { from: '1.5', labels: '["1r"]' },
      { from: '0', labels: '[]' },
      { from: '0', labels: '[1]' },
      { from: '0', labels: '{' },
    ])
      expect(readRange(form(fields as Record<string, string>))).toBe('invalid');
  });
});
