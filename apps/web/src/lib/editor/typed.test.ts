/**
 * What was typed into a word and is then unassigned comes out of it: the
 * cases are those a tester met with, clicking beside the space aimed at.
 */
import { describe, expect, it } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { applyOps, fromText, isToken, sequentialIds, type Stream, type Token } from '@varians/core';
import { buildModel, type ModelOptions } from './model.ts';
import { modelEdit, modelExtensions, modelField } from './state.ts';
import { liftTyped, typedField } from './typed.ts';

/** A text of words on lines, `|6` before the first of segment 6, `-` at the end of the first part of a divided word. */
function textOf(text: string): Stream {
  const stream = fromText(text.replace(/\|\d+ /gu, ''), { ids: sequentialIds(), lang: 'grc' });
  const tokens = stream.items.filter(isToken);
  text
    .replace(/\|(\d+) /gu, '|$1')
    .split(/\s+/u)
    .forEach((part, k) => {
      const number = /^\|(\d)/u.exec(part)?.[1];
      if (number) tokens[k]!.segment = { segmentId: number };
    });
  for (const token of tokens)
    if (token.form.endsWith('-')) {
      token.form = token.form.slice(0, -1);
      token.joinNext = true;
    }
  return stream;
}

const told = (stream: Stream) =>
  stream.items
    .map((item) => {
      if (item.kind === 'break') return '/';
      const start = item.segment ? `|${item.segment.segmentId} ` : '';
      const outside = item.unassigned ? '°' : '';
      return `${start}${outside}${isToken(item) ? item.form : item.type}${isToken(item) && item.joinNext ? '-' : ''}`;
    })
    .join(' ');

/** An editor's state with the caret at `^` in a word named by its text. */
class Typist {
  state: EditorState;
  private readonly ids = sequentialIds('n');

  constructor(
    public stream: Stream,
    at: string,
    options: ModelOptions = { form: 'written' },
  ) {
    const model = buildModel(stream, options);
    const doc = model.ledger.text;
    this.state = EditorState.create({
      doc,
      selection: { anchor: doc.indexOf(at.replace('^', '')) + at.indexOf('^') },
      extensions: [modelField.init(() => ({ model, ops: [] })), typedField, modelExtensions],
    });
  }

  run(spec: TransactionSpec): this {
    this.state = this.state.update(spec).state;
    return this;
  }

  type(text: string): this {
    for (const letter of text) {
      const { head } = this.state.selection.main;
      this.run({
        changes: { from: head, insert: letter },
        selection: { anchor: head + letter.length },
        userEvent: 'input.type',
      });
    }
    return this;
  }

  backspace(): this {
    const { head } = this.state.selection.main;
    return this.run({ changes: { from: head - 1, to: head }, userEvent: 'delete.backward' });
  }

  caret(by: number): this {
    return this.run({ selection: { anchor: this.state.selection.main.head + by } });
  }

  /** Alt+L: the text afterwards with the caret in it; null where nothing was typed into a word. */
  unassign(): string | null {
    const { model } = this.state.field(modelField);
    const typed = this.state.field(typedField);
    const doc = this.state.doc.toString();
    const lifted = typed && liftTyped(model, doc, typed, this.ids);
    if (!lifted) return null;
    const { reverse } = applyOps(model.view.stream, lifted.ops);
    this.run({
      changes: lifted.change,
      selection: { anchor: lifted.caret },
      effects: modelEdit.of({ ops: lifted.ops, reverse }),
      userEvent: 'input',
    });
    const after = this.state.field(modelField).model;
    expect(after.misaligned).toBe(false);
    this.stream = after.view.stream;
    const { head } = this.state.selection.main;
    const text = this.state.doc.toString();
    return `${text.slice(0, head)}^${text.slice(head)}`;
  }
}

const verse = '|5 μεν ἥκουσιν. ἀλλʼ ὦ φιλτάτη\n|6 ἐλθεῖν γυναιξί';

describe('a name typed into a word and unassigned', () => {
  it('stands beside the word, on the side the caret was nearer to, and the word is whole', () => {
    const at = (place: string, name = 'κα ') => {
      const typist = new Typist(textOf(verse), place);
      const text = typist.type(name).unassign();
      return [text?.split('\n').find((l) => l.includes('^')), told(typist.stream).split(' / ')];
    };
    // A letter before the end of the word: what was meant was the space after it.
    expect(at('ἀλλ^ʼ')).toEqual([
      'μεν ἥκουσιν. ἀλλʼ κα ^ὦ φιλτάτη',
      ['|5 μεν ἥκουσιν. ἀλλʼ °κα ὦ φιλτάτη', '|6 ἐλθεῖν γυναιξί'],
    ]);
    expect(at('ἥκουσιν^.')[0]).toBe('μεν ἥκουσιν. κα ^ἀλλʼ ὦ φιλτάτη');
    expect(at('ἐλθεῖ^ν')[1]![1]).toBe('|6 ἐλθεῖν °κα γυναιξί');
    // A letter after its beginning, or in the middle: before it, as a speaker is put into an edition.
    expect(at('ἀ^λλʼ')[0]).toBe('μεν ἥκουσιν. κα ^ἀλλʼ ὦ φιλτάτη');
    expect(at('ἀλ^λʼ')[0]).toBe('μεν ἥκουσιν. κα ^ἀλλʼ ὦ φιλτάτη');
    // At its very end, with no space before the name: also after a full stop.
    expect(at('ἥκουσιν.^')[0]).toBe('μεν ἥκουσιν. κα ^ἀλλʼ ὦ φιλτάτη');
    expect(at('ἥκουσιν.^', 'κα')[0]).toBe('μεν ἥκουσιν. κα ^ἀλλʼ ὦ φιλτάτη');
    expect(at('ἀλλʼ^')[1]![0]).toBe('|5 μεν ἥκουσιν. ἀλλʼ °κα ὦ φιλτάτη');
    // Without the space after it, within the word or before it.
    expect(at('ἀλλ^ʼ', 'κα')[0]).toBe('μεν ἥκουσιν. ἀλλʼ κα ^ὦ φιλτάτη');
    expect(at('^ἀλλʼ', 'κα')[0]).toBe('μεν ἥκουσιν. κα ^ἀλλʼ ὦ φιλτάτη');
    // At the end of a line a space follows, for the next word.
    expect(at('φιλτάτ^η')[0]).toBe('μεν ἥκουσιν. ἀλλʼ ὦ φιλτάτη κα ^');
  });

  it('gives the word back its forms, features and place, and leaves it the word it was', () => {
    const stream = textOf(verse);
    const word = stream.items.find((i): i is Token => isToken(i) && i.form === 'ἐλθεῖν')!;
    word.norm = 'ἔλθειν';
    word.marks = [{ kind: 'unclear', from: 4, to: 6 }];
    const before = structuredClone(word);
    const typist = new Typist(stream, 'ἐλθ^εῖν');
    typist.type('χορός ').unassign();
    const now = typist.stream.items.filter(isToken).slice(5);
    // The segment begins with what stands first in it, as it does wherever a word is put in there.
    expect(told({ items: now })).toBe('|6 °χορός ἐλθεῖν γυναιξί');
    expect(now[1]).toEqual({ ...before, segment: undefined });
    expect(now[0]!.lang).toBe('grc');
    // Typed in the normalized form, which alone is shown.
    const read = new Typist(stream, 'ἔλθει^ν', { form: 'read' });
    read.type('κα ').unassign();
    expect(read.stream.items.find((i) => i.id === word.id)).toEqual(before);
  });

  it('may be more words than one, of which the last is unassigned, and may have been mended', () => {
    const several = new Typist(textOf(verse), 'ἀλλ^ʼ');
    several.type('ὁ χορός ').unassign();
    expect(told(several.stream).split(' / ')[0]).toBe('|5 μεν ἥκουσιν. ἀλλʼ ὁ °χορός ὦ φιλτάτη');
    const mended = new Typist(textOf(verse), 'ἀλλ^ʼ');
    mended.type('λα').backspace().type('υ ').unassign();
    expect(told(mended.stream).split(' / ')[0]).toBe('|5 μεν ἥκουσιν. ἀλλʼ °λυ ὦ φιλτάτη');
  });

  it('never comes between the two parts of a divided word', () => {
    const divided = '|5 ὦ φιλ-\nτάτη τί';
    const first = new Typist(textOf(divided), 'φι^λ');
    first.type('κα ').unassign();
    expect(told(first.stream)).toBe('|5 ὦ °κα φιλ- / τάτη τί');
    const second = new Typist(textOf(divided), 'τ^άτη');
    second.type('κα ').unassign();
    expect(told(second.stream)).toBe('|5 ὦ φιλ- / τάτη °κα τί');
  });
});

describe('what is unassigned as it stands', () => {
  const none = (typist: Typist) => expect(typist.unassign()).toBeNull();

  it('is a name typed between two words, or before a word with a space after it', () => {
    none(new Typist(textOf(verse), 'ἀλλʼ^').type(' κα '));
    none(new Typist(textOf(verse), '^ἀλλʼ').type('κα '));
  });

  it('is a word whose end was typed on, one whose letters were typed over, and one that is unassigned already', () => {
    none(new Typist(textOf(verse), 'γυναιξί^').type('ν'));
    const over = new Typist(textOf(verse), 'ἐλ^θεῖν');
    const { head } = over.state.selection.main;
    over.run({
      changes: { from: head, to: head + 1, insert: 'τ' },
      selection: { anchor: head + 1 },
      userEvent: 'input.type',
    });
    none(over);
    const stream = textOf(verse);
    (stream.items[1] as Token).unassigned = true;
    none(new Typist(stream, 'ἥκουσ^ιν.').type('σ'));
  });

  it('is a word that lacked a letter, now put into it; a sign, or a letter with a space after it, is a name', () => {
    none(new Typist(textOf(verse), 'ἐλθ^εῖν').type('σ'));
    const sign = new Typist(textOf(verse), 'ἀλλ^ʼ');
    sign.type(':').unassign();
    expect(told(sign.stream).split(' / ')[0]).toBe('|5 μεν ἥκουσιν. ἀλλʼ °: ὦ φιλτάτη');
    const letter = new Typist(textOf(verse), 'ἀλλ^ʼ');
    letter.type('κ ').unassign();
    expect(told(letter.stream).split(' / ')[0]).toBe('|5 μεν ἥκουσιν. ἀλλʼ °κ ὦ φιλτάτη');
  });

  it('is the last word where one mended the end of a word and typed on', () => {
    none(new Typist(textOf(verse), 'γυναιξί^').type('ν τάδε κα '));
    none(new Typist(textOf(verse), 'γυναιξί^').backspace().backspace().type('κι '));
    none(new Typist(textOf(verse), 'γυναιξ^ί').type('ν').backspace().backspace().type('σ'));
  });

  it('is a word the caret has come back to', () => {
    none(new Typist(textOf(verse), 'ἀλλ^ʼ').type('κα').caret(-3).caret(3));
  });
});
