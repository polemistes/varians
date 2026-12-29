import { describe, expect, it } from 'vitest';
import type { Item, Token } from '@varians/core';
import {
  DEFAULT_SIGLA,
  LEIDEN_SIGLA,
  plainLine,
  printLine,
  tokenParts,
  type EditionSigla,
} from './marks';

const t = (id: string, form: string, extra: Partial<Token> = {}): Token => ({
  kind: 'token',
  id,
  form,
  ...extra,
});
const print = (items: Item[], sigla: EditionSigla = DEFAULT_SIGLA) =>
  plainLine(printLine(items, sigla));

describe('printLine', () => {
  it('separates words by spaces, and not a word divided at a line end', () => {
    expect(
      print([t('a', 'μῆνιν'), t('b', 'ἄει', { joinNext: true }), t('c', 'δε'), t('d', 'θεά')]),
    ).toBe('μῆνιν ἄειδε θεά');
  });

  it('draws a hyphen after the last word of a line the end divides, outside its text', () => {
    const items = [t('a', 'μῆνιν'), t('b', 'ἄει', { joinNext: true })];
    expect(plainLine(printLine(items, DEFAULT_SIGLA, 'read', true))).toBe('μῆνιν ἄει-');
    expect(printLine(items, DEFAULT_SIGLA, 'read', true)[1]).toMatchObject({
      parts: [{ text: 'ἄει' }],
      hyphen: true,
    });
    // Nothing to divide where the last word is whole, or where the line's end is not shown.
    expect(plainLine(printLine([t('a', 'μῆνιν')], DEFAULT_SIGLA, 'read', true))).toBe('μῆνιν');
    expect(plainLine(printLine(items, DEFAULT_SIGLA, 'read', false))).toBe('μῆνιν ἄει');
  });

  it('runs a prose paragraph on over its line breaks, joining the parts of a word they divide', () => {
    const items: Item[] = [
      t('a', 'ἀνα', { joinNext: true }),
      { kind: 'break', id: 'b1', type: 'line' },
      t('b', 'στασις'),
      { kind: 'break', id: 'b2', type: 'line' },
      t('c', 'δε', { marks: [{ kind: 'supplied' }] }),
      { kind: 'break', id: 'b3', type: 'line' },
      t('d', 'μοι', { marks: [{ kind: 'supplied' }] }),
    ];
    // The run of supplied words goes over the break between them, which is not shown.
    expect(print(items)).toBe('ἀναστασις ⟨δε μοι⟩');
  });

  it('brackets a run of supplied words once, in the edition convention', () => {
    const items = [
      t('a', 'οὐλομένην'),
      t('b', 'ἣ', { marks: [{ kind: 'supplied' }] }),
      t('c', 'μυρί᾽', { marks: [{ kind: 'supplied' }] }),
      t('d', 'Ἀχαιοῖς'),
    ];
    expect(print(items)).toBe('οὐλομένην ⟨ἣ μυρί᾽⟩ Ἀχαιοῖς');
    const pieces = printLine(items, DEFAULT_SIGLA);
    expect(pieces[1]).toMatchObject({ kind: 'token', before: '⟨', after: '' });
    expect(pieces[2]).toMatchObject({ kind: 'token', before: '', after: '⟩' });
    expect(print(items, { ...DEFAULT_SIGLA, supplied: ['<', '>'] })).toBe(
      'οὐλομένην <ἣ μυρί᾽> Ἀχαιοῖς',
    );
  });

  it('brackets what the editor deletes, and does not strike it through', () => {
    const items = [t('a', 'καὶ', { marks: [{ kind: 'surplus' }] }), t('b', 'δῖος')];
    expect(print(items)).toBe('[καὶ] δῖος');
    const token = printLine(items)[0]!;
    expect(token.kind === 'token' && token.parts.every((p) => !p.struck)).toBe(true);
  });

  it('puts the brackets before the punctuation where they were set on the letters alone', () => {
    const surplus = { kind: 'surplus', from: 0, to: 3 };
    expect(print([t('a', 'καὶ,', { marks: [surplus] }), t('b', 'δῖος')])).toBe('[καὶ], δῖος');
    // Printed in another form than the one it was set on, it has the whole word.
    expect(print([t('a', 'ΚΑΙ,', { norm: 'καὶ,', marks: [surplus] })])).toBe('[καὶ,]');
  });

  it('puts the crux before one word, and around several', () => {
    expect(print([t('a', 'ἔριδι', { marks: [{ kind: 'crux' }] }), t('b', 'ξυνέηκε')])).toBe(
      '†ἔριδι ξυνέηκε',
    );
    expect(
      print([
        t('a', 'ἔριδι', { marks: [{ kind: 'crux' }] }),
        t('b', 'ξυνέηκε', { marks: [{ kind: 'crux' }] }),
        t('c', 'μάχεσθαι'),
      ]),
    ).toBe('†ἔριδι ξυνέηκε† μάχεσθαι');
  });

  it('closes a run at an object between the words', () => {
    const items: Item[] = [
      t('a', 'α', { marks: [{ kind: 'supplied' }] }),
      { kind: 'object', id: 'l', type: 'lacuna', attrs: { extent: 'one line' } },
      t('b', 'β', { marks: [{ kind: 'supplied' }] }),
    ];
    expect(print(items)).toBe('⟨α⟩ *** ⟨β⟩');
    expect(printLine(items)[1]).toMatchObject({ kind: 'lacuna', text: '***', extent: 'one line' });
  });

  it('prints lacunae with the edition sign, gaps, paratext and blank spaces', () => {
    const items: Item[] = [
      { kind: 'object', id: 's', type: 'paratext', attrs: { type: 'speaker' }, text: 'ΧΟ.' },
      t('a', 'ἰώ'),
      { kind: 'object', id: 'l', type: 'lacuna' },
      { kind: 'object', id: 'g', type: 'gap', attrs: { quantity: 6, unit: 'character' } },
      { kind: 'object', id: 'v', type: 'space' },
      { kind: 'object', id: 'f', type: 'figure', text: 'a bird' },
    ];
    const pieces = printLine(items, { ...DEFAULT_SIGLA, lacuna: '<...>' });
    expect(pieces.map((p) => p.kind)).toEqual(['paratext', 'token', 'lacuna', 'gap', 'space']);
    expect(pieces[0]).toMatchObject({ type: 'speaker', text: 'ΧΟ.' });
    expect(pieces[2]).toMatchObject({ text: '<...>', extent: null });
    expect(pieces[3]).toMatchObject({ quantity: 6, unit: 'character' });
    expect(plainLine(pieces)).toBe('ΧΟ. ἰώ <...> […] vac.');
  });
});

describe('a gap that is not transcribed', () => {
  const items: Item[] = [
    t('a', 'ἰώ'),
    {
      kind: 'object',
      id: 'n',
      type: 'gap',
      attrs: { reason: 'ellipsis', desc: 'non transcribed' },
    },
    {
      kind: 'object',
      id: 'm',
      type: 'gap',
      attrs: { reason: 'ellipsis', quantity: 3, unit: 'line' },
    },
    { kind: 'object', id: 'g', type: 'gap', attrs: { reason: 'lost', quantity: 3 } },
    t('b', 'μοί'),
  ];

  it('prints as what it is, not as text lost', () => {
    const pieces = printLine(items, LEIDEN_SIGLA);
    expect(pieces.filter((p) => p.kind === 'gap')).toMatchObject([
      { untranscribed: true },
      { untranscribed: true, quantity: 3, unit: 'line' },
      { untranscribed: false },
    ]);
    expect(plainLine(pieces)).toBe('ἰώ (not transcribed) (not transcribed) […] μοί');
  });
});

describe('tokenParts', () => {
  it('dots every marked letter that is unclear', () => {
    expect(tokenParts(t('a', 'θεά', { marks: [{ kind: 'unclear' }] }))).toEqual([{ text: 'θ̣ε̣ά̣' }]);
    expect(tokenParts(t('a', 'θεά', { marks: [{ kind: 'unclear', from: 1, to: 2 }] }))).toEqual([
      { text: 'θε̣ά' },
    ]);
  });

  it('brackets supplied letters inside a word', () => {
    expect(tokenParts(t('a', 'ἄειδε', { marks: [{ kind: 'supplied', from: 3, to: 5 }] }))).toEqual([
      { text: 'ἄει⟨δε⟩' },
    ]);
    expect(
      tokenParts(t('a', 'ἄειδε', { marks: [{ kind: 'supplied', from: 0, to: 2 }] }), LEIDEN_SIGLA),
    ).toEqual([{ text: '[ἄε]ιδε' }]);
  });

  it('strikes through what the scribe deleted', () => {
    expect(tokenParts(t('a', 'ἔθηκε', { marks: [{ kind: 'del', from: 0, to: 1 }] }))).toEqual([
      { text: 'ἔ', struck: true },
      { text: 'θηκε' },
    ]);
  });

  it('prints the read form, or the written form when asked', () => {
    const token = t('a', 'ΜΗΝΗΝ', { norm: 'μῆνιν', marks: [{ kind: 'unclear', from: 0, to: 1 }] });
    expect(tokenParts(token)).toEqual([{ text: 'μῆνιν' }]);
    expect(tokenParts(token, DEFAULT_SIGLA, 'written')).toEqual([{ text: 'Μ̣ΗΝΗΝ' }]);
  });
});
