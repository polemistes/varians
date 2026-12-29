import { describe, expect, it } from 'vitest';
import { EditorState, type Transaction } from '@codemirror/state';
import { history, redo, undo } from '@codemirror/commands';
import {
  applyOps,
  fromText,
  sequentialIds,
  toText,
  type Op,
  type Stream,
  type Token,
} from '@varians/core';
import type { Form } from './bridge.ts';
import { buildModel } from './model.ts';
import { modelExtensions, modelField } from './state.ts';
import { tidyingOf, tidyPlaces } from './tidy.ts';

/** An editor's state with its whole stream beside it, tidied after each step as the view is. */
class Editor {
  state: EditorState;
  whole: Stream;

  constructor(stream: Stream | string, form: Form = 'written') {
    this.whole =
      typeof stream === 'string' ? fromText(stream, { lang: 'grc', ids: sequentialIds() }) : stream;
    const model = buildModel(this.whole, { form });
    this.state = EditorState.create({
      doc: model.ledger.text,
      extensions: [
        modelField.init(() => ({ model, ops: [] })),
        modelExtensions,
        tidyPlaces,
        history(),
      ],
    });
  }

  private take(tr: Transaction): void {
    this.state = tr.state;
    const ops: Op[] = tr.state.field(modelField).ops;
    if (tr.docChanged && ops.length) this.whole = applyOps(this.whole, ops).stream;
    const spec = tidyingOf(this.state);
    if (spec) this.take(this.state.update(spec));
  }

  /** Delete the first occurrence of some letters, as after a double click on them. */
  remove(letters: string): this {
    const from = this.text.indexOf(letters);
    this.take(
      this.state.update({
        changes: { from, to: from + letters.length },
        selection: { anchor: from },
        userEvent: 'delete.backward',
      }),
    );
    return this;
  }

  type(letters: string): this {
    for (const letter of letters) {
      const at = this.state.selection.main.head;
      this.take(
        this.state.update({
          changes: { from: at, insert: letter },
          selection: { anchor: at + 1 },
          userEvent: 'input.type',
        }),
      );
    }
    return this;
  }

  caret(at: number): this {
    this.take(this.state.update({ selection: { anchor: at }, userEvent: 'select' }));
    return this;
  }

  run(command: typeof undo): this {
    command({ state: this.state, dispatch: (tr: Transaction) => this.take(tr) });
    return this;
  }

  get text(): string {
    return this.state.doc.toString();
  }

  word(form: string): Token | undefined {
    return this.whole.items.find((i): i is Token => i.kind === 'token' && i.form === form);
  }
}

describe('the space a deleted word leaves', () => {
  it('stays while the caret stands there, and is one when it has left', () => {
    const e = new Editor('πάντας Λυ ἀλλʼ ἐγώ').remove('Λυ');
    expect(e.text).toBe('πάντας  ἀλλʼ ἐγώ');
    e.caret(6).caret(8);
    expect(e.text).toBe('πάντας  ἀλλʼ ἐγώ');
    e.caret(10);
    expect(e.text).toBe('πάντας ἀλλʼ ἐγώ');
    expect(e.state.selection.main.head).toBe(9);
    expect(toText(e.whole)).toBe('πάντας ἀλλʼ ἐγώ');
  });

  it('is found by the word typed in its place', () => {
    const e = new Editor('πάντας Λυ ἀλλʼ').remove('Λυ').type('καὶ').caret(0);
    expect(e.text).toBe('πάντας καὶ ἀλλʼ');
    expect(new Editor('πάντας Λυ ἀλλʼ').remove('Λυ').type('καὶ ').caret(0).text).toBe(
      'πάντας καὶ ἀλλʼ',
    );
  });

  it('goes at the beginning and the end of a line', () => {
    expect(new Editor('Λυ χαῖρε\nκαὶ σύ').remove('Λυ').caret(5).text).toBe('χαῖρε\nκαὶ σύ');
    expect(new Editor('χαῖρε Λυ\nκαὶ σύ').remove('Λυ').caret(9).text).toBe('χαῖρε\nκαὶ σύ');
  });

  it('is left alone where no word was deleted', () => {
    const e = new Editor('πάντας ἀλλʼ').caret(6).type(' ').caret(0);
    expect(e.text).toBe('πάντας  ἀλλʼ');
  });
});

describe('punctuation a deleted word leaves', () => {
  it('goes to the word before it', () => {
    const e = new Editor('πάντας Λυ, ἀλλʼ ἐγώ').remove('Λυ');
    expect(e.text).toBe('πάντας , ἀλλʼ ἐγώ');
    e.caret(0);
    expect(e.text).toBe('πάντας, ἀλλʼ ἐγώ');
    expect(toText(e.whole)).toBe('πάντας, ἀλλʼ ἐγώ');
    expect(e.word('πάντας,')?.id).toBe('t1');
    expect(e.whole.items).toHaveLength(3);
  });

  it('stays with the word typed in its place', () => {
    const e = new Editor('πάντας Λυ, ἀλλʼ').remove('Λυ').type('καὶ').caret(0);
    expect(e.text).toBe('πάντας καὶ, ἀλλʼ');
  });

  it('stays where no word stands before it on the line', () => {
    expect(new Editor('καὶ σύ\nΛυ. χαῖρε').remove('Λυ').caret(0).text).toBe('καὶ σύ\n. χαῖρε');
  });

  it('is not a bracket, nor the dots of Leiden', () => {
    expect(new Editor('πάντας Λυ] ἀλλʼ').remove('Λυ').caret(0).text).toBe('πάντας ] ἀλλʼ');
    expect(new Editor('πάντας Λυ... ἀλλʼ').remove('Λυ').caret(0).text).toBe('πάντας ... ἀλλʼ');
  });

  it('of the text does not go to an unassigned word', () => {
    const stream = fromText('Κα Λυ, ἀλλʼ', { ids: sequentialIds() });
    (stream.items[0] as Token).unassigned = true;
    expect(new Editor(stream).remove('Λυ').caret(0).text).toBe('Κα , ἀλλʼ');
  });

  it('leaves the beginning of its segment to the word after it', () => {
    const stream = fromText('πάντας Λυ, ἀλλʼ', { ids: sequentialIds() });
    (stream.items[1] as Token).segment = { segmentId: 's2' };
    const e = new Editor(stream).remove('Λυ').caret(0);
    expect(e.word('ἀλλʼ')?.segment).toEqual({ segmentId: 's2' });
  });

  it('goes to the word before it in both forms', () => {
    const forms = () => {
      const stream = fromText('παντας λυ, αλλ', { ids: sequentialIds() });
      (stream.items[0] as Token).norm = 'πάντας';
      (stream.items[1] as Token).norm = 'Λυ,';
      return stream;
    };
    const written = new Editor(forms()).remove('λυ').caret(0);
    expect(written.whole.items[0]).toMatchObject({ form: 'παντας,', norm: 'πάντας,' });
    const read = new Editor(forms(), 'read').remove('Λυ').caret(0);
    expect(read.text).toBe('πάντας, αλλ');
    expect(read.whole.items[0]).toMatchObject({ form: 'παντας,', norm: 'πάντας,' });
    expect(read.whole.items).toHaveLength(2);
  });
});

describe('the undo', () => {
  it('takes back the deletion and what it left in one step', () => {
    const e = new Editor('πάντας Λυ, ἀλλʼ ἐγώ');
    const before = e.whole;
    e.remove('Λυ').caret(14).run(undo);
    expect(e.text).toBe('πάντας Λυ, ἀλλʼ ἐγώ');
    expect(e.whole).toEqual(before);
    expect(e.state.field(modelField).model.misaligned).toBeFalsy();
    e.run(redo);
    expect(e.text).toBe('πάντας, ἀλλʼ ἐγώ');
    expect(toText(e.whole)).toBe('πάντας, ἀλλʼ ἐγώ');
    e.run(undo);
    expect(e.whole).toEqual(before);
  });
});
