import { describe, expect, it } from 'vitest';
import { expandLabels, followingLabel, labelRuns, labelsAfter } from './labels';

const textsOf = (labels: string[]) => labelRuns(labels).map((run) => run.text);

function expanded(spec: string): string[] {
  const result = expandLabels(spec);
  if (!result.ok) throw new Error(result.error);
  return result.labels;
}

describe('labels as ranges', () => {
  it('gives a series as one range and the labels of none by themselves', () => {
    const labels = [
      'piatto.anteriore',
      'controguardia.anteriore',
      ...expanded('1r-1v'),
      ...expanded('Ir-Iv'),
      ...expanded('1r-234v'),
      'controguardia.posteriore',
    ];
    expect(labelRuns(labels)).toEqual([
      { text: 'piatto.anteriore', count: 1 },
      { text: 'controguardia.anteriore', count: 1 },
      { text: '1r-1v', count: 2 },
      { text: 'Ir-Iv', count: 2 },
      { text: '1r-234v', count: 468 },
      { text: 'controguardia.posteriore', count: 1 },
    ]);
  });

  it('is the reverse of what Add Pages makes of a range', () => {
    for (const spec of [
      '111r-127v',
      '1v-3r',
      '1-20',
      '008-011',
      '098-102',
      'p. 1-20',
      'f. 1r-3v',
      'col. i-xxiv',
      'I-IV',
      'a-d',
      'fr. a-d',
      'Ir-IIIv',
      '001R-002V',
      'MS-A 1-3',
      'IMG_0001-0120',
    ])
      expect(textsOf(expanded(spec))).toEqual([spec]);
  });

  it('breaks a range where a label is missing, out of order, or written in another way', () => {
    expect(textsOf(['1r', '1v', '2v', '3r'])).toEqual(['1r-1v', '2v-3r']);
    expect(textsOf(['2', '1', '3'])).toEqual(['2', '1', '3']);
    expect(textsOf(['p. 1', 'p. 2', 'P. 3'])).toEqual(['p. 1-2', 'P. 3']);
    expect(textsOf(['1r', '1V'])).toEqual(['1r', '1V']);
    expect(textsOf(['7', '7'])).toEqual(['7', '7']);
    expect(textsOf(['fr. 1', 'fr. 2 verso'])).toEqual(['fr. 1', 'fr. 2 verso']);
    expect(textsOf([])).toEqual([]);
  });

  it('reads a letter that could be a numeral as the labels beside it are', () => {
    expect(textsOf(['h', 'i', 'j'])).toEqual(['h-j']);
    expect(textsOf(['i', 'ii', 'iii'])).toEqual(['i-iii']);
    expect(textsOf(['c', 'd', 'e'])).toEqual(['c-e']);
  });
});

describe('flyleaves in capital numerals', () => {
  it('are read as ranges and continued', () => {
    expect(expanded('Ir-IIv')).toEqual(['Ir', 'Iv', 'IIr', 'IIv']);
    expect(followingLabel('Iv')).toBe('IIr');
    expect(labelsAfter('f. IIIv', 2)).toEqual(['f. IVr', 'f. IVv']);
  });

  it('leave the numerals and the letters as they are', () => {
    expect(followingLabel('iv')).toBe('v');
    expect(expanded('i-iv')).toEqual(['i', 'ii', 'iii', 'iv']);
    // A leaf called C is a letter, as a page called C is.
    expect(followingLabel('Cv')).toBeNull();
    expect(expandLabels('Ir-3v').ok).toBe(false);
  });
});
