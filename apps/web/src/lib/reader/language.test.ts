import { describe, expect, it } from 'vitest';
import { isGreek, offersDictionary } from './language.ts';

describe('isGreek', () => {
  it('names ancient and modern Greek, with subtags', () => {
    expect([isGreek('grc'), isGreek('el'), isGreek('grc-x-doric'), isGreek('la')]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(isGreek(undefined)).toBe(false);
  });
});

describe('offersDictionary', () => {
  it('offers the dictionary for a Greek word, and for a word without a language in Greek letters', () => {
    expect(offersDictionary({ lang: 'grc', form: 'λόγος' })).toBe(true);
    expect(offersDictionary({ form: 'λόγος' })).toBe(true);
    expect(offersDictionary({ form: 'ΜΗΝΙΝ' })).toBe(true);
  });

  it('does not offer it for a word in another language, or without one in other letters', () => {
    expect(offersDictionary({ lang: 'la', form: 'λόγος' })).toBe(false);
    expect(offersDictionary({ form: 'arma' })).toBe(false);
    expect(offersDictionary({ form: 'ⲁⲣⲁⲕ' })).toBe(false);
  });
});
