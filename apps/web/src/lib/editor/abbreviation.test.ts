import { describe, expect, it } from 'vitest';
import {
  applyOps,
  exportTranscriptionTei,
  importTei,
  proposeReadForm,
  sequentialIds,
  toLeidenPlus,
  tokenProfile,
  type Op,
  type Token,
} from '@varians/core';
import { abbreviationOf, abbreviationOp, noAbbreviationOp } from './abbreviation.ts';

const token = (fields: Partial<Token>): Token => ({ kind: 'token', id: 't1', form: '', ...fields });
const after = (word: Token, op: Op): Token =>
  applyOps({ items: [word] }, [op]).stream.items[0] as Token;

describe('an abbreviation', () => {
  it('begins with the word in both fields, without the punctuation after it', () => {
    expect(abbreviationOf(token({ form: 'πράγματος,' }))).toEqual({
      written: 'πράγματος',
      standsFor: 'πράγματος',
    });
    expect(abbreviationOf(token({ form: 'πράγμ', norm: 'πράγματος' }))).toEqual({
      written: 'πράγμ',
      standsFor: 'πράγματος',
    });
  });

  it('makes the letters written the diplomatic form and what they stand for the normalized', () => {
    const word = token({ form: 'πράγματος', unchecked: true, norm: 'πράγματος' });
    const made = after(word, abbreviationOp(word, { written: 'πράγμ', standsFor: 'πράγματος' }));
    expect(made).toMatchObject({
      form: 'πράγμ',
      norm: 'πράγματος',
      marks: [{ kind: 'abbr', attrs: { expan: 'πράγματος' } }],
    });
    expect(made.unchecked).toBeFalsy();
    expect(abbreviationOf(made)).toEqual({ written: 'πράγμ', standsFor: 'πράγματος' });
    // As the other ways of making one have it: the rules propose it, the TEI and Leiden+ say it.
    expect(proposeReadForm(made.form, made.marks, tokenProfile(made))).toBe('πράγματος');
    const xml = exportTranscriptionTei({ stream: { items: [made] }, title: 'T' });
    expect(xml).toContain('<choice><abbr>πράγμ</abbr><expan>πράγματος</expan></choice>');
    expect(toLeidenPlus({ items: [made] })).toContain('(πράγμ(ατος))');
  });

  it('keeps the punctuation in both forms, and out of the abbreviation', () => {
    const word = token({ form: 'πράγματος,' });
    const made = after(word, abbreviationOp(word, { written: 'πράγμ', standsFor: 'πράγματος' }));
    expect(made).toMatchObject({
      form: 'πράγμ,',
      norm: 'πράγματος,',
      marks: [{ kind: 'abbr', attrs: { expan: 'πράγματος' }, from: 0, to: 5 }],
    });
    expect(proposeReadForm(made.form, made.marks, tokenProfile(made))).toBe('πράγματος,');
  });

  it('is a symbol where nothing is written but a sign', () => {
    const word = token({ form: 'καὶ' });
    const made = after(word, abbreviationOp(word, { written: '', standsFor: 'καὶ' }));
    expect(made).toMatchObject({
      form: 'καὶ',
      marks: [{ kind: 'abbr', attrs: { expan: 'καὶ', symbol: true } }],
    });
    expect(made.norm).toBeFalsy();
    expect(abbreviationOf(made)).toEqual({ written: '', standsFor: 'καὶ' });
    const xml = exportTranscriptionTei({ stream: { items: [made] }, title: 'T' });
    expect(xml).toContain('<expan><ex>καὶ</ex></expan>');
    const back = importTei(xml, { ids: sequentialIds(), as: 'verbatim' }).stream.items[0];
    expect(back).toMatchObject({ form: 'καὶ', marks: made.marks });
  });

  it('keeps what is said of the letters that are still there', () => {
    const word = token({
      form: 'πράγματος',
      marks: [
        { kind: 'unclear', from: 0, to: 2 },
        { kind: 'damage', from: 3, to: 9 },
        { kind: 'hi', from: 7, to: 9 },
      ],
    });
    const made = after(word, abbreviationOp(word, { written: 'πράγμ', standsFor: 'πράγματος' }));
    expect(made.marks).toEqual([
      { kind: 'unclear', from: 0, to: 2 },
      { kind: 'damage', from: 3, to: 5 },
      { kind: 'abbr', attrs: { expan: 'πράγματος' } },
    ]);
  });

  it('is taken away with the two forms left as they are', () => {
    const word = token({ form: 'πράγματος' });
    const made = after(word, abbreviationOp(word, { written: 'πράγμ', standsFor: 'πράγματος' }));
    const gone = after(made, noAbbreviationOp(made));
    expect(gone).toMatchObject({ form: 'πράγμ', norm: 'πράγματος' });
    expect(gone.marks).toBeFalsy();
  });
});
