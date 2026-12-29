import { describe, expect, it } from 'vitest';
import {
  differOnlyInFold,
  fold,
  greekLower,
  isAllCaps,
  stripDiacritics,
  trimPunctuation,
  trimPunctuationAt,
} from './fold.ts';
import { NormalizationMemory, agreeUnderFold, defaultProfile, proposeReadForm } from './profile.ts';

const greek = defaultProfile('grc');

describe('fold', () => {
  it('ignores case, final sigma and punctuation by default', () => {
    expect(fold('Μῆνιν,')).toBe(fold('μῆνιν'));
    expect(fold('ΜΗΝΙΣ')).toBe(fold('μηνισ'));
    expect(fold('θεός·')).toBe('θεόσ');
    expect(fold('ἄλγε᾽')).toBe('ἄλγε');
    expect(fold("ἄλγε'")).toBe('ἄλγε');
  });

  it('keeps accents unless told to strip them', () => {
    expect(fold('σφωε')).not.toBe(fold('σφῶε'));
    expect(fold('σφωε', { ...greek.fold, stripDiacritics: true })).toBe(
      fold('σφῶε', { ...greek.fold, stripDiacritics: true }),
    );
  });

  it('compares composed and decomposed Greek as equal', () => {
    expect(fold('ἐκ')).toBe(fold('ἐκ'));
  });

  it('folds Latin u and v when asked', () => {
    const latin = defaultProfile('la');
    expect(fold('Virtus', latin.fold)).toBe('uirtus');
    expect(fold('iam', latin.fold)).toBe(fold('jam', latin.fold));
  });

  it('tells orthographic differences from real ones', () => {
    expect(differOnlyInFold('ἄλγε᾽', 'ἄλγε', greek.fold)).toBe(true);
    expect(differOnlyInFold('ἄλγεα', 'ἄλγε', greek.fold)).toBe(false);
  });

  it('strips diacritics and places final sigma', () => {
    expect(stripDiacritics('Ἀχιλῆος')).toBe('Αχιληος');
    expect(greekLower('ΑΧΙΛΗΟΣ ΟΥΛΟΜΕΝΗΝ')).toBe('αχιληος ουλομενην');
    expect(isAllCaps('ΜΗΝΙΝ')).toBe(true);
    expect(isAllCaps('Μῆνιν')).toBe(false);
    expect(isAllCaps('123')).toBe(false);
  });
});

describe('trimPunctuationAt', () => {
  it('takes the punctuation off one edge of a phrase and keeps the rest', () => {
    expect(trimPunctuationAt('ἄειδε, θεὰ,', 'start')).toBe('ἄειδε, θεὰ,');
    expect(trimPunctuationAt('ἄειδε, θεὰ,', 'end')).toBe('ἄειδε, θεὰ');
    expect(trimPunctuationAt('· ἄειδε', 'start')).toBe('ἄειδε');
    expect(trimPunctuationAt('ἄλγε᾽', 'end')).toBe('ἄλγε᾽');
  });

  it('leaves a phrase that is only punctuation as it is, and agrees with trimming both edges', () => {
    expect(trimPunctuationAt('…', 'start')).toBe('…');
    const phrase = '«ἄειδε, θεὰ.»';
    expect(trimPunctuationAt(trimPunctuationAt(phrase, 'start'), 'end')).toBe(
      trimPunctuation(phrase),
    );
  });
});

describe('proposeReadForm', () => {
  it('lowercases majuscule Greek with the final sigma, and nothing else', () => {
    expect(proposeReadForm('ΑΧΙΛΗΟΣ', undefined, greek)).toBe('αχιληος');
    expect(proposeReadForm('Μῆνιν', undefined, greek)).toBeUndefined();
    expect(proposeReadForm('μηνιν', undefined, greek)).toBeUndefined();
  });

  it('expands an abbreviation', () => {
    expect(proposeReadForm('ΚΣ', [{ kind: 'abbr', attrs: { expan: 'Κύριος' } }], greek)).toBe(
      'Κύριος',
    );
    expect(
      proposeReadForm('ΙΗΣ', [{ kind: 'abbr', attrs: { expan: 'ΙΗΣΟΥΣ' }, from: 0, to: 3 }], greek),
    ).toBe('ιησους');
  });

  it('reads Latin v and j as u and i', () => {
    expect(proposeReadForm('VIRTVS', undefined, defaultProfile('la'))).toBe('uirtus');
  });
});

describe('agreeUnderFold', () => {
  it('confirms ΜΗΝΙΝ against μῆνιν and not ΜΗΝΗΝ', () => {
    expect(agreeUnderFold('ΜΗΝΙΝ', 'μῆνιν', greek)).toBe(true);
    expect(agreeUnderFold('ΜΗΝΗΝ', 'μῆνιν', greek)).toBe(false);
  });
});

describe('NormalizationMemory', () => {
  it('remembers confirmed pairs and proposes them', () => {
    const memory = new NormalizationMemory();
    memory.remember('ΜΗΝΗΝ', 'μῆνιν');
    memory.remember('ΜΗΝΗΝ', 'μῆνιν');
    memory.remember('ΑΕΙΔΕ', 'ἄειδε');
    expect(memory.propose('ΜΗΝΗΝ')).toBe('μῆνιν');
    expect(memory.propose('ΘΕΑ')).toBeUndefined();
    expect(memory.toJSON()[0]).toEqual({ form: 'ΜΗΝΗΝ', norm: 'μῆνιν', count: 2 });
    memory.forget('ΜΗΝΗΝ');
    expect(memory.propose('ΜΗΝΗΝ')).toBeUndefined();
  });

  it('has the last read form confirmed for a written one, also where that is the written form itself', () => {
    const memory = new NormalizationMemory([{ form: 'μὲν', norm: 'παρὰ', count: 7 }]);
    memory.remember('μὲν', 'μέν');
    expect(memory.entry('μὲν')).toEqual({ form: 'μὲν', norm: 'μέν', count: 1 });
    memory.remember('μὲν', 'μὲν');
    expect(memory.toJSON()).toEqual([{ form: 'μὲν', norm: 'μὲν', count: 1 }]);
  });

  it('knows an abbreviation for one as long as the pair is the same and nothing else is said of it', () => {
    const memory = new NormalizationMemory();
    memory.remember('γρ', 'γὰρ', true);
    memory.remember('γρ', 'γὰρ');
    expect(memory.entry('γρ')).toEqual({ form: 'γρ', norm: 'γὰρ', count: 2, abbreviation: true });
    memory.remember('γρ', 'γὰρ', false);
    expect(memory.entry('γρ')?.abbreviation).toBeUndefined();
    memory.remember('γρ', 'γὰρ', true);
    memory.remember('γρ', 'γράφει');
    expect(memory.entry('γρ')).toEqual({ form: 'γρ', norm: 'γράφει', count: 1 });
  });
});
