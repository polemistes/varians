import { describe, expect, it } from 'vitest';
import {
  applyOps,
  correctionPairs,
  fromText,
  isToken,
  sequentialIds,
  units,
  type Mark,
  type Stream,
  type Token,
} from '@varians/core';
import type { Form } from './bridge.ts';
import { correctionOf, correctionOps, type CorrectionWords } from './correction.ts';

const text = (words: string): Stream => fromText(words, { lang: 'grc', ids: sequentialIds() });

const tokenOf = (stream: Stream, form: string): Token =>
  stream.items.find((i): i is Token => isToken(i) && i.form === form)!;

/** The correction made on the words that read so, in the text after it. */
function correct(
  stream: Stream,
  selected: string[],
  given: Partial<CorrectionWords>,
  form: Form = 'written',
  ids = sequentialIds('n'),
) {
  const found = correctionOf(
    stream,
    form,
    selected.map((word) => tokenOf(stream, word).id),
  )!;
  const edit = correctionOps(stream, form, found, { ...found, ...given }, ids);
  const applied = applyOps(stream, edit.ops);
  expect(applyOps(applied.stream, applied.reverse).stream).toEqual(stream);
  return { found, edit, stream: applied.stream };
}

/** `-ab` deleted, `+ab` added, `=` before both where the two are tied, `/` a line break. */
function shown(stream: Stream): string {
  return stream.items
    .map((item) => {
      if (!isToken(item)) return '/';
      const marks = new Set((item.marks ?? []).map((m) => m.kind));
      const sign =
        (marks.has('subst') ? '=' : '') + (marks.has('del') ? '-' : marks.has('add') ? '+' : '');
      return sign + item.form;
    })
    .join(' ');
}

const read = (stream: Stream, state: 'original' | 'corrected') =>
  units(stream, 0, stream.items.length, state).map((unit) => unit.text);

const marksOf = (stream: Stream, form: string): Mark[] => tokenOf(stream, form).marks ?? [];

describe('a correction made on words that carry none', () => {
  it('begins with the words in both fields, without the stop after them', () => {
    const found = correctionOf(text('πρὶν ἐλθεῖν. τί'), 'written', ['t2'])!;
    expect(found).toMatchObject({ first: 'ἐλθεῖν', second: 'ἐλθεῖν', letters: false });
    expect(found.hand).toBeUndefined();
    expect(correctionOf(text('πρὶν'), 'written', [])).toBeNull();
  });

  it('puts what was first written before the word, which stays the word it was', () => {
    const before = text('πρὶν ἐλθεῖν. τί');
    Object.assign(before.items[1] as Token, { segment: { segmentId: 's1' }, norm: 'ἐλθεῖν.' });
    const { edit, stream } = correct(before, ['ἐλθεῖν.'], { first: 'ἐνθεῖν', hand: 'h2', seq: 1 });
    expect(shown(stream)).toBe('πρὶν =-ἐνθεῖν =+ἐλθεῖν. τί');
    expect(tokenOf(stream, 'ἐλθεῖν.').id).toBe('t2');
    expect(tokenOf(stream, 'ἐνθεῖν')).toEqual({
      kind: 'token',
      id: 'n1',
      lang: 'grc',
      form: 'ἐνθεῖν',
      segment: { segmentId: 's1' },
      marks: [{ kind: 'subst' }, { kind: 'del', attrs: { hand: 'h2', seq: 1 } }],
    });
    expect(tokenOf(stream, 'ἐλθεῖν.').segment).toBeFalsy();
    expect(edit).toMatchObject({ made: ['n1'], last: 't2' });
    expect(read(stream, 'original')).toEqual(['πρὶν', 'ἐνθεῖν', 'τί']);
    expect(read(stream, 'corrected')).toEqual(['πρὶν', 'ἐλθεῖν.', 'τί']);
  });

  it('puts what it was corrected to after the word, with its stop', () => {
    const before = text('πρὶν ἐνθεῖν. τί');
    (before.items[2] as Token).segment = { segmentId: 's2' };
    const { edit, stream } = correct(before, ['ἐνθεῖν.'], { second: 'ἐλθεῖν' });
    expect(shown(stream)).toBe('πρὶν =-ἐνθεῖν =+ἐλθεῖν. τί');
    expect(tokenOf(stream, 'ἐνθεῖν').id).toBe('t2');
    // The segment after it begins where it did.
    expect(tokenOf(stream, 'ἐλθεῖν.').segment).toBeUndefined();
    expect(tokenOf(stream, 'τί').segment).toEqual({ segmentId: 's2' });
    expect(edit.last).toBe('n1');
  });

  it('is a plain addition or deletion where one field is empty, and the stop is not said to be so', () => {
    const added = correct(text('πρὶν ἐλθεῖν. τί'), ['ἐλθεῖν.'], { first: '', hand: 'h2' });
    expect(shown(added.stream)).toBe('πρὶν +ἐλθεῖν. τί');
    expect(marksOf(added.stream, 'ἐλθεῖν.')).toEqual([
      { kind: 'add', attrs: { hand: 'h2' }, from: 0, to: 6 },
    ]);
    const deleted = correct(text('πρὶν ἐλθεῖν τί'), ['ἐλθεῖν'], { second: '' });
    expect(marksOf(deleted.stream, 'ἐλθεῖν')).toEqual([{ kind: 'del' }]);
  });

  it('takes several words for one, and a word divided between two lines', () => {
    const { stream } = correct(text('ἀλλὰ μὴ δὲ τί'), ['μὴ', 'δὲ'], { second: 'μήτε' });
    expect(shown(stream)).toBe('ἀλλὰ =-μὴ =-δὲ =+μήτε τί');
    expect(correctionPairs(stream.items)).toHaveLength(1);
    const divided = text('πρὶν ἐλ\nθεῖν τί');
    (divided.items[1] as Token).joinNext = true;
    const across = correct(divided, ['ἐλ', 'θεῖν'], { first: 'ἐνθεῖν' });
    expect(across.found.second).toBe('ἐλθεῖν');
    expect(shown(across.stream)).toBe('πρὶν =-ἐνθεῖν =+ἐλ / =+θεῖν τί');
  });

  it('takes the marks of single letters away, and lets the hand be given to them while the words stay', () => {
    const before = text('εἰρειημένον');
    (before.items[0] as Token).marks = [
      { kind: 'unclear', from: 0, to: 1 },
      { kind: 'del', from: 3, to: 5, attrs: { hand: 'h2' } },
      { kind: 'add', from: 5, to: 6, attrs: { hand: 'h2' } },
    ];
    expect(correctionOf(before, 'written', ['t1'])).toMatchObject({ letters: true, hand: 'h2' });
    const { stream } = correct(before, ['εἰρειημένον'], {
      first: 'εἰρειμένον',
      second: 'εἰρημένον',
    });
    expect(shown(stream)).toBe('=-εἰρειμένον =+εἰρημένον');
    expect(tokenOf(stream, 'εἰρημένον').id).toBe('t1');
    expect(marksOf(stream, 'εἰρημένον').map((m) => m.kind)).toEqual(['subst', 'add']);
  });

  it('is of the form shown', () => {
    const before = text('ελθειν');
    (before.items[0] as Token).norm = 'ἐλθεῖν';
    const { stream } = correct(before, ['ελθειν'], { first: 'ἐνθεῖν' }, 'read');
    expect(stream.items.map((t) => [(t as Token).form, (t as Token).norm])).toEqual([
      ['ἐνθεῖν', undefined],
      ['ελθειν', 'ἐλθεῖν'],
    ]);
  });
});

describe('a correction changed', () => {
  const made = () =>
    correct(text('πρὶν ἐλθεῖν. τί'), ['ἐλθεῖν.'], { first: 'ἐνθεῖν', hand: 'h2' }).stream;

  it('opens on either of its words with both fields filled', () => {
    for (const word of ['ἐνθεῖν', 'ἐλθεῖν.'])
      expect(correctionOf(made(), 'written', [tokenOf(made(), word).id])).toMatchObject({
        plain: [],
        first: 'ἐνθεῖν',
        second: 'ἐλθεῖν',
        hand: 'h2',
      });
  });

  it('changes the word that was changed, and the hand on both', () => {
    const { stream } = correct(made(), ['ἐνθεῖν'], { first: 'ἐνθῆν', hand: 'h3' });
    expect(shown(stream)).toBe('πρὶν =-ἐνθῆν =+ἐλθεῖν. τί');
    expect(tokenOf(stream, 'ἐνθῆν').id).toBe('n1');
    for (const word of ['ἐνθῆν', 'ἐλθεῖν.'])
      expect(marksOf(stream, word)[1]!.attrs).toEqual({ hand: 'h3' });
  });

  it('is a plain deletion or addition when a field is emptied', () => {
    const deleted = correct(made(), ['ἐλθεῖν.'], { second: '' }).stream;
    expect(shown(deleted)).toBe('πρὶν -ἐνθεῖν. τί');
    const start = made();
    (start.items[1] as Token).segment = { segmentId: 's1' };
    const added = correct(start, ['ἐνθεῖν'], { first: '' }).stream;
    expect(shown(added)).toBe('πρὶν +ἐλθεῖν. τί');
    expect(tokenOf(added, 'ἐλθεῖν.').segment).toEqual({ segmentId: 's1' });
  });

  it('is made of a plain deletion or addition when the other field is filled', () => {
    const deleted = text('πρὶν ἐνθεῖν τί');
    (deleted.items[1] as Token).marks = [{ kind: 'del', attrs: { rend: 'erased', hand: 'h2' } }];
    const { found, stream } = correct(deleted, ['ἐνθεῖν'], { second: 'ἐλθεῖν' });
    expect(found).toMatchObject({ first: 'ἐνθεῖν', second: '', hand: 'h2' });
    expect(shown(stream)).toBe('πρὶν =-ἐνθεῖν =+ἐλθεῖν τί');
    expect(marksOf(stream, 'ἐνθεῖν')[1]).toEqual({
      kind: 'del',
      attrs: { rend: 'erased', hand: 'h2' },
    });
    const swapped = correct(stream, ['ἐνθεῖν'], { first: '' }).stream;
    expect(shown(swapped)).toBe('πρὶν +ἐλθεῖν τί');
    const back = { first: 'ἐνθεῖν', second: '' };
    expect(shown(correct(swapped, ['ἐλθεῖν'], back, 'written', sequentialIds('m')).stream)).toBe(
      'πρὶν -ἐνθεῖν τί',
    );
  });

  it('keeps the order in which the two stand, as in a papyrus', () => {
    const papyrus = text('ὑπὲρ τοῦ της');
    (papyrus.items[1] as Token).marks = [
      { kind: 'subst' },
      { kind: 'add', attrs: { place: 'inline' } },
    ];
    (papyrus.items[2] as Token).marks = [{ kind: 'subst' }, { kind: 'del' }];
    const { edit, stream } = correct(papyrus, ['της'], { second: 'τοῦ πατρὸς', hand: 'h2' });
    expect(shown(stream)).toBe('ὑπὲρ =+τοῦ =+πατρὸς =-της');
    expect(marksOf(stream, 'τοῦ')[1]!.attrs).toEqual({ place: 'inline', hand: 'h2' });
    expect(edit.last).toBe('t3');
  });
});

describe('the place of the words added', () => {
  const places = (stream: Stream) =>
    stream.items
      .filter(isToken)
      .map((t) => (t.marks ?? []).filter((m) => m.kind !== 'subst').map((m) => m.attrs?.place));

  it('is on what was added and not on what was deleted, and is there when the window opens again', () => {
    const { found, stream } = correct(text('πρὶν ἐλθεῖν τί'), ['ἐλθεῖν'], {
      first: 'ἐνθεῖν',
      place: 'above',
      hand: 'h2',
    });
    expect(found.place).toBeUndefined();
    expect(marksOf(stream, 'ἐνθεῖν')[1]).toEqual({ kind: 'del', attrs: { hand: 'h2' } });
    expect(marksOf(stream, 'ἐλθεῖν')[1]).toEqual({
      kind: 'add',
      attrs: { place: 'above', hand: 'h2' },
    });
    for (const word of ['ἐνθεῖν', 'ἐλθεῖν'])
      expect(correctionOf(stream, 'written', [tokenOf(stream, word).id])!.place).toBe('above');
  });

  it('is said of a plain addition, and of a plain deletion nothing', () => {
    const added = correct(text('τάδε δʼ αὖ'), ['δʼ'], { first: '', place: 'above' }).stream;
    expect(marksOf(added, 'δʼ')).toEqual([{ kind: 'add', attrs: { place: 'above' } }]);
    const deleted = correct(text('τάδε δʼ αὖ'), ['δʼ'], { second: '', place: 'above' }).stream;
    expect(marksOf(deleted, 'δʼ')).toEqual([{ kind: 'del' }]);
  });

  it('is changed, taken away, or stays what an import gave it', () => {
    const imported = text('τάδε δʼ αὖ');
    (imported.items[1] as Token).marks = [
      { kind: 'add', attrs: { place: 'interlinear', rend: 'small' } },
    ];
    const kept = correct(imported, ['δʼ'], { hand: 'h2' });
    expect(kept.found.place).toBe('interlinear');
    expect(marksOf(kept.stream, 'δʼ')[0]!.attrs).toEqual({
      place: 'interlinear',
      rend: 'small',
      hand: 'h2',
    });
    const changed = correct(imported, ['δʼ'], { place: 'margin' }).stream;
    expect(marksOf(changed, 'δʼ')[0]!.attrs).toEqual({ rend: 'small', place: 'margin' });
    const none = correct(imported, ['δʼ'], { place: undefined }).stream;
    expect(marksOf(none, 'δʼ')[0]!.attrs).toEqual({ rend: 'small' });
  });

  it('is of every word added; words an import gave places of their own keep them until it is changed', () => {
    const several = text('ὑπὲρ τοῦ πατρὸς');
    (several.items[1] as Token).marks = [{ kind: 'add', attrs: { place: 'above' } }];
    (several.items[2] as Token).marks = [{ kind: 'add', attrs: { place: 'margin' } }];
    const both = ['τοῦ', 'πατρὸς'];
    expect(places(correct(several, both, { hand: 'h2' }).stream)).toEqual([
      [],
      ['above'],
      ['margin'],
    ]);
    expect(places(correct(several, both, { place: 'below' }).stream)).toEqual([
      [],
      ['below'],
      ['below'],
    ]);
    const longer = correct(several, both, { second: 'τοῦ πατρὸς αὐτοῦ' }).stream;
    expect(places(longer)).toEqual([[], ['above'], ['margin'], ['above']]);
  });

  it('is taken from the letters that were added, when the correction is made one of whole words', () => {
    const before = text('εἰρημένον');
    (before.items[0] as Token).marks = [
      { kind: 'add', from: 3, to: 4, attrs: { place: 'above', hand: 'h2' } },
    ];
    const { found, stream } = correct(before, ['εἰρημένον'], { first: 'εἰρμένον' });
    expect(found).toMatchObject({ letters: true, place: 'above' });
    expect(marksOf(stream, 'εἰρημένον')[1]).toEqual({
      kind: 'add',
      attrs: { place: 'above', hand: 'h2' },
    });
  });
});
