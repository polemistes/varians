import { describe, expect, it } from 'vitest';
import { fromText, sequentialIds, type Mark, type Stream, type Token } from '@varians/core';
import { buildDecorations } from './decorations.ts';
import { buildModel } from './model.ts';

/** "arma virumque" in Latin, "μῆνιν ἄειδε" in Greek on the next line, "cano" in Latin, then a word without a language. */
function mixed(): Stream {
  const s = fromText('arma virumque\nμῆνιν ἄειδε cano x', { lang: 'la', ids: sequentialIds() });
  for (const item of s.items) {
    if (item.kind !== 'token') continue;
    if (item.form === 'μῆνιν' || item.form === 'ἄειδε') item.lang = 'grc';
    if (item.form === 'x') delete item.lang;
  }
  return s;
}

describe('buildDecorations', () => {
  it('draws nothing for the language of the words', () => {
    const languages = buildModel(mixed(), { form: 'written' });
    const none = buildModel(
      fromText('arma virumque\nμῆνιν ἄειδε cano x', { ids: sequentialIds() }),
      {
        form: 'written',
      },
    );
    const drawn = (model: typeof languages) => {
      const out: [number, number][] = [];
      buildDecorations(model, false).between(0, model.ledger.text.length, (from, to) => {
        out.push([from, to]);
      });
      return out;
    };
    expect(drawn(languages)).toEqual(drawn(none));
  });

  /** The marks drawn on a text of one word: each kind with the letters it is drawn on. */
  function marksOn(token: Partial<Token> & { marks: Mark[] }, form: 'written' | 'read') {
    const stream = fromText('εἰρειημένον', { lang: 'grc', ids: sequentialIds() });
    Object.assign(stream.items[0] as Token, token);
    const model = buildModel(stream, { form });
    const out: string[] = [];
    buildDecorations(model, false).between(0, model.ledger.text.length, (from, to, value) => {
      const kind = (value.spec as { attributes?: Record<string, string> }).attributes?.[
        'data-kind'
      ];
      if (kind) out.push(`${kind} ${model.ledger.text.slice(from, to)}`);
    });
    return out;
  }
  // The scribe put η over the ει he had dotted.
  const corrected: Mark[] = [
    { kind: 'del', from: 3, to: 5 },
    { kind: 'add', from: 5, to: 6 },
  ];

  it('draws a correction of some letters on those letters, and not on the word as corrected', () => {
    const word = { norm: 'εἰρημένον', marks: corrected };
    expect(marksOn(word, 'written')).toEqual(['del ει', 'add η']);
    expect(marksOn(word, 'read')).toEqual([]);
    // Where the two forms are the same, the letters are there in both.
    expect(marksOn({ marks: corrected }, 'read')).toEqual(['del ει', 'add η']);
    expect(marksOn({ norm: 'εἰρειημένον', marks: corrected }, 'read')).toEqual(['del ει', 'add η']);
  });

  it('draws the correction of a whole word on both forms, and another mark on some letters over the word', () => {
    const word = { form: 'ΕΙΡΗΜΕΝΟΝ.', norm: 'εἰρημένον.' };
    expect(marksOn({ ...word, marks: [{ kind: 'del', from: 0, to: 9 }] }, 'read')).toEqual([
      'del εἰρημένον.',
    ]);
    expect(marksOn({ ...word, marks: [{ kind: 'unclear', from: 1, to: 2 }] }, 'read')).toEqual([
      'unclear εἰρημένον.',
    ]);
  });
});
