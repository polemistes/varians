import { describe, expect, it } from 'vitest';
import { fromText, sequentialIds, type Stream } from '@varians/core';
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
});
