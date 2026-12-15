import { describe, expect, it } from 'vitest';
import { applyOps, fromText, sequentialIds, type Token } from '@varians/core';
import { languageOps, languagesInOrder, sharedLanguage, wordIds } from './language.ts';

/** arma (la) μῆνιν (grc) virumque (la) ἄειδε (grc), then a line, then nescio without a language. */
function mixed() {
  const s = fromText('arma μῆνιν virumque ἄειδε\nnescio', { lang: 'la', ids: sequentialIds() });
  (s.items[1] as Token).lang = 'grc';
  (s.items[3] as Token).lang = 'grc';
  delete (s.items[5] as Token).lang;
  return s;
}

describe('languagesInOrder', () => {
  it('lists each language once, in the order it first occurs', () => {
    expect(languagesInOrder(mixed().items)).toEqual(['la', 'grc']);
  });

  it('lists nothing for a text without words', () => {
    expect(languagesInOrder([])).toEqual([]);
  });
});

describe('wordIds', () => {
  it('names every word and nothing else', () => {
    expect(wordIds(mixed())).toEqual(['t1', 't2', 't3', 't4', 't6']);
  });
});

describe('sharedLanguage', () => {
  it('is the language the words share, none where none has one, and nothing where they differ', () => {
    const s = mixed();
    expect(sharedLanguage(s, ['t1', 't3'])).toBe('la');
    expect(sharedLanguage(s, ['t6'])).toBeNull();
    expect(sharedLanguage(s, ['t1', 't2'])).toBeUndefined();
    expect(sharedLanguage(s, ['t3', 't6'])).toBeUndefined();
    expect(sharedLanguage(s, [])).toBeUndefined();
  });
});

describe('languageOps', () => {
  it('sets the language of the words that have another or none', () => {
    const s = mixed();
    const ops = languageOps(s, wordIds(s), 'grc');
    expect(ops).toEqual([
      { t: 'set', id: 't1', fields: { lang: 'grc' } },
      { t: 'set', id: 't3', fields: { lang: 'grc' } },
      { t: 'set', id: 't6', fields: { lang: 'grc' } },
    ]);
    expect(languagesInOrder(applyOps(s, ops).stream.items)).toEqual(['grc']);
  });

  it('takes the language away with none, from the words that have one', () => {
    const s = mixed();
    const ops = languageOps(s, ['t1', 't2', 't6'], null);
    expect(ops).toEqual([
      { t: 'set', id: 't1', fields: { lang: null } },
      { t: 'set', id: 't2', fields: { lang: null } },
    ]);
    const after = applyOps(s, ops).stream;
    expect(after.items.slice(0, 2).some((item) => 'lang' in item)).toBe(false);
    expect(languagesInOrder(after.items)).toEqual(['la', 'grc']);
  });
});
