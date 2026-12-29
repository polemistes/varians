import { describe, expect, it } from 'vitest';
import {
  applyOps,
  defaultProfile,
  fromText,
  isToken,
  NormalizationMemory,
  sequentialIds,
  words,
  type Op,
  type Stream,
  type Token,
} from '@varians/core';
import {
  autoConfirmOps,
  confirmTokens,
  distinctPairs,
  dropWrittenFormOps,
  keepReadForms,
  keepWrittenFormOps,
  typedReadForms,
  uncheckedIn,
  wordsGone,
  worthRemembering,
} from './normalization.ts';

const wire = (ops: Op[]): Op[] => JSON.parse(JSON.stringify(ops)) as Op[];

describe('typed read forms', () => {
  it('reads the pairs set operations leave: a cleared one reads as it is written', () => {
    const s = fromText('ΜΗΝΙΝ ΑΕΙΔΕ', { lang: 'grc', ids: sequentialIds() });
    const ops: Op[] = [
      { t: 'set', id: 't1', fields: { norm: 'μῆνιν' } },
      { t: 'set', id: 't2', fields: { norm: undefined } },
    ];
    const after = applyOps(s, ops).stream;
    expect(typedReadForms(ops, after)).toEqual([
      { tokenId: 't1', pair: { form: 'ΜΗΝΙΝ', norm: 'μῆνιν' } },
      { tokenId: 't2', pair: { form: 'ΑΕΙΔΕ', norm: 'ΑΕΙΔΕ' } },
    ]);
    expect(typedReadForms([{ t: 'set', id: 't1', fields: { form: 'x' } }], after)).toEqual([]);
  });

  it('are remembered as they are written only where something else is remembered for them', () => {
    const memory = new NormalizationMemory([{ form: 'μὲν', norm: 'παρὰ', count: 1 }]);
    expect(worthRemembering({ form: 'μὲν', norm: 'μὲν' }, memory)).toBe(true);
    expect(worthRemembering({ form: 'δὲ', norm: 'δὲ' }, memory)).toBe(false);
    expect(worthRemembering({ form: 'δὲ', norm: 'δέ' }, memory)).toBe(true);
    memory.remember('μὲν', 'μὲν');
    expect(worthRemembering({ form: 'μὲν', norm: 'μὲν' }, memory)).toBe(false);
  });

  it('removes repeated pairs', () => {
    expect(
      distinctPairs([
        { form: 'a', norm: 'b' },
        { form: 'a', norm: 'b' },
        { form: 'a', norm: 'c' },
      ]),
    ).toHaveLength(2);
  });
});

describe('confirming', () => {
  function unchecked() {
    const s = fromText('ΜΗΝΙΝ ΑΛΓΕΑ', { lang: 'grc', ids: sequentialIds() });
    Object.assign(s.items[0] as Token, { norm: 'μῆνιν', unchecked: true });
    Object.assign(s.items[1] as Token, { norm: 'ἄλγε᾽', unchecked: true });
    return s;
  }

  it('clears the check marks of the chosen words and teaches the memory', () => {
    const s = unchecked();
    const memory = new NormalizationMemory();
    const { ops, pairs } = confirmTokens(s, ['t2'], memory);
    const after = applyOps(s, wire(ops)).stream;
    expect(uncheckedIn(after).map((t) => t.id)).toEqual(['t1']);
    expect(pairs).toEqual([{ form: 'ΑΛΓΕΑ', norm: 'ἄλγε᾽' }]);
    expect(memory.propose('ΑΛΓΕΑ')).toBe('ἄλγε᾽');
  });

  it('confirms by itself a word whose forms agree under the fold', () => {
    const s = unchecked();
    const ops = autoConfirmOps(s, ['t1', 't2'], defaultProfile('grc'));
    expect(ops).toEqual([{ t: 'set', id: 't1', fields: { unchecked: null } }]);
  });
});

describe('switching the written form', () => {
  it('on: the text becomes the read form and the written form a copy', () => {
    const s = fromText('μῆνιν ἄειδε', { lang: 'grc', ids: sequentialIds() });
    (s.items[1] as Token).norm = 'ἀείδε';
    const after = applyOps(s, wire(keepWrittenFormOps(s))).stream;
    expect(after.items.map((t) => [(t as Token).form, (t as Token).norm])).toEqual([
      ['μῆνιν', 'μῆνιν'],
      ['ἄειδε', 'ἀείδε'],
    ]);
  });

  /** φιλ-τάτη divided at the end of a line, with these read forms. */
  const divided = (first?: string, second?: string) => {
    const s = fromText('ΦΙΛ\nΤΑΤΗ ΤΙ', { lang: 'grc', ids: sequentialIds() });
    Object.assign(s.items[0] as Token, { joinNext: true, ...(first ? { norm: first } : {}) });
    if (second) (s.items[2] as Token).norm = second;
    return s;
  };

  it('on and off again: a divided word is read whole', () => {
    const on = applyOps(divided(), wire(keepWrittenFormOps(divided()))).stream;
    expect(words(on).map((w) => w.norm)).toEqual(['ΦΙΛΤΑΤΗ', 'ΤΙ']);
    const whole = applyOps(divided('φιλτάτη'), wire(keepWrittenFormOps(divided('φιλτάτη')))).stream;
    expect(words(whole).map((w) => w.norm)).toEqual(['φιλτάτη', 'ΤΙ']);
    for (const s of [divided('φιλτάτη'), divided('φιλ', 'τάτη')]) {
      const off = applyOps(s, wire(dropWrittenFormOps(s))).stream;
      expect(words(off).map((w) => [w.form, w.norm])).toEqual([
        ['φιλτάτη', 'φιλτάτη'],
        ['ΤΙ', 'ΤΙ'],
      ]);
    }
  });

  it('off: the read form becomes the only form, ranged marks cover the word', () => {
    const s = fromText('ΜΗΝΙΝ ΘΕΑ', { lang: 'grc', ids: sequentialIds() });
    Object.assign(s.items[0] as Token, {
      norm: 'μῆνιν',
      unchecked: true,
      marks: [{ kind: 'unclear', from: 1, to: 2 }],
    });
    const after = applyOps(s, wire(dropWrittenFormOps(s))).stream;
    expect(after.items[0]).toEqual({
      kind: 'token',
      id: 't1',
      lang: 'grc',
      form: 'μῆνιν',
      marks: [{ kind: 'unclear' }],
    });
    expect(after.items[1]).toEqual({ kind: 'token', id: 't2', lang: 'grc', form: 'ΘΕΑ' });
  });

  it('off: a correction of some letters goes with them, and one of the word stays', () => {
    const s = fromText('εἰρειημένον ΕΝΘΕΙΝ. ΤΕ', { lang: 'grc', ids: sequentialIds() });
    Object.assign(s.items[0] as Token, {
      norm: 'εἰρημένον',
      marks: [
        { kind: 'del', from: 3, to: 5 },
        { kind: 'add', from: 5, to: 6 },
      ],
    });
    Object.assign(s.items[1] as Token, {
      norm: 'ἐνθεῖν.',
      marks: [{ kind: 'del', from: 0, to: 6 }],
    });
    const after = applyOps(s, wire(dropWrittenFormOps(s))).stream;
    expect(after.items.map((t) => [(t as Token).form, (t as Token).marks])).toEqual([
      ['εἰρημένον', undefined],
      ['ἐνθεῖν.', [{ kind: 'del' }]],
      ['ΤΕ', undefined],
    ]);
  });
});

describe('the rules of each word', () => {
  it('confirms by itself a word whose forms agree under the fold of its own language', () => {
    // virum read as uirum agrees in Latin, which reads v as u, and not by the general rules.
    const s = fromText('virum virum', { lang: 'la', ids: sequentialIds() });
    delete (s.items[1] as Token).lang;
    for (const item of s.items) {
      (item as Token).norm = 'uirum';
      (item as Token).unchecked = true;
    }
    expect(autoConfirmOps(s, ['t1', 't2'])).toEqual([
      { t: 'set', id: 't1', fields: { unchecked: null } },
    ]);
  });
});

describe('wordsGone', () => {
  it('names the words deleted by their written forms', () => {
    const s = fromText('παντας λυ, αλλ', { lang: 'grc', ids: sequentialIds() });
    (s.items[1] as Token).norm = 'Λυ,';
    const ops: Op[] = [
      { t: 'delete', ids: ['t2'] },
      { t: 'set', id: 't1', fields: { form: 'παντας,' } },
    ];
    expect(wordsGone(s, ops, applyOps(s, ops).stream)).toEqual(['λυ']);
  });

  it('names nothing that is still there, nor a sign that stood alone', () => {
    const s = fromText('αλλ , λυ', { ids: sequentialIds() });
    const moved: Op[] = [
      { t: 'replace', ids: ['t1', 't2', 't3'], items: [s.items[2]!, s.items[0]!] },
    ];
    expect(wordsGone(s, moved, applyOps(s, moved).stream)).toEqual([]);
  });
});

describe('a command that changes one form', () => {
  const after = (s: Stream, ops: Op[]) => applyOps(s, wire(keepReadForms(s, ops))).stream;
  const forms = (s: Stream) =>
    s.items.filter(isToken).map((t) => (t.norm === undefined ? t.form : `${t.form}=${t.norm}`));
  const set = (id: string, fields: Record<string, unknown>): Op => ({ t: 'set', id, fields });

  it('leaves the other as it was', () => {
    const s = fromText('καρδίαν τί', { lang: 'grc', ids: sequentialIds() });
    expect(forms(after(s, [set('t1', { form: 'καρδιαν' })]))).toEqual(['καρδιαν=καρδίαν', 'τί']);
    expect(forms(after(s, [set('t1', { form: 'κρδια', norm: 'καρδία' })]))).toEqual([
      'κρδια=καρδία',
      'τί',
    ]);
    const back = after(after(s, [set('t1', { form: 'ΚΑΡΔΙΑΝ' })]), [
      set('t1', { form: 'καρδίαν' }),
    ]);
    expect(forms(back)).toEqual(['καρδίαν', 'τί']);
    expect(keepReadForms(s, [{ t: 'delete', ids: ['t1'] }])).toEqual([
      { t: 'delete', ids: ['t1'] },
    ]);
  });

  it('says how the other parts of a divided word read, when one of them is given a read form', () => {
    const s = fromText('φιλ\nτάτη τί', { lang: 'grc', ids: sequentialIds() });
    (s.items[0] as Token).joinNext = true;
    const read = (ops: Op[]) => words(after(s, ops)).map((w) => w.norm);
    expect(read([set('t1', { norm: 'Φιλ' })])).toEqual(['Φιλτάτη', 'τί']);
    expect(read([set('t1', { form: 'ΦΙΛ' }), set('t3', { form: 'ΤΑΤΗ' })])).toEqual([
      'φιλτάτη',
      'τί',
    ]);
    expect(read([set('t3', { norm: null, unchecked: null })])).toEqual(['φιλτάτη', 'τί']);
  });
});
