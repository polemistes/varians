import { describe, expect, it } from 'vitest';
import { fromText, sequentialIds } from '@varians/core';
import { asWrittenLines, describeSetAside, lineCount } from './view.ts';
import type { Token } from '@varians/core';

describe('lineCount and describeSetAside', () => {
  it('counts lines with words', () => {
    expect(lineCount(fromText('a b\n\nc', { lang: 'en', ids: sequentialIds() }))).toBe(2);
    expect(lineCount({ items: [] })).toBe(0);
  });

  it('says what a conflict set aside', () => {
    const typed = fromText('νέον', { lang: 'grc', ids: sequentialIds('n') });
    const out = describeSetAside([
      { t: 'insert', after: 'x', items: typed.items },
      { t: 'set', id: 'a', fields: { norm: 'ἄειδε' } },
      { t: 'set', id: 'b', fields: { marks: [] } },
      { t: 'delete', ids: ['c', 'd'] },
    ]);
    expect(out).toEqual({ words: ['νέον', 'ἄειδε'], removed: 2, other: 1 });
  });
});

describe('asWrittenLines', () => {
  it('runs the words of a line together, keeping recorded separators', () => {
    const s = fromText('ΜΗΝΙΝ ΑΕΙΔΕ ΘΕΑ\nΠΗΛΗΙΑΔΕΩ', { lang: 'grc', ids: sequentialIds() });
    (s.items[2] as Token).sep = 'interpunct';
    expect(asWrittenLines(s)).toEqual(['ΜΗΝΙΝΑΕΙΔΕ·ΘΕΑ', 'ΠΗΛΗΙΑΔΕΩ']);
  });
});
