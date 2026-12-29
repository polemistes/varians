import { describe, expect, it } from 'vitest';
import { ADDITION_PLACES, placeOptions, placeWords } from './places.ts';

describe('the places of an addition', () => {
  it('are told in words, several in a row, and as they came where they are unknown', () => {
    expect(placeWords('above')).toBe('above the line');
    expect(placeWords('margin left')).toBe('in the margin, at the left');
    expect(placeWords('supralinear')).toBe('supralinear');
  });

  it('are offered after the choice that says nothing', () => {
    expect(placeOptions('Not stated')).toEqual([
      { value: '', label: 'Not stated' },
      { value: 'inline', label: 'In the line' },
      { value: 'above', label: 'Above the line' },
      { value: 'below', label: 'Below the line' },
      { value: 'margin', label: 'In the margin' },
      { value: 'overstrike', label: 'Over what stood there' },
    ]);
  });

  it('have the value an import gave among them, so that it can stay', () => {
    expect(placeOptions('Not stated', 'above')).toHaveLength(ADDITION_PLACES.length + 1);
    expect(placeOptions('Not stated', 'interlinear').at(-1)).toEqual({
      value: 'interlinear',
      label: 'Between the lines',
    });
    expect(placeOptions('Not stated', 'supralinear').at(-1)).toEqual({
      value: 'supralinear',
      label: 'Supralinear',
    });
  });
});
