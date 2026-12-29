/**
 * Words with two forms: what is typed in one of them leaves the other as it
 * is, and a word added, taken away, divided or put together is so in both.
 */
import { describe, expect, it } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { history, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { fromText, isToken, sequentialIds, words, type Stream, type Token } from '@varians/core';
import type { Form } from './bridge.ts';
import { buildModel, type ModelOptions } from './model.ts';
import { editIntent, modelExtensions, modelField } from './state.ts';

/** `ΜΕΝ=μὲν τι φιλ-/τάτη`: a read form after `=`, a word divided at the end of a line by `-/`. */
function textOf(text: string): Stream {
  const bare = text.replace(/=[^\s/-]+/gu, '').replace(/-\//gu, '\n');
  const stream = fromText(bare.replace(/ \/ /gu, '\n'), { ids: sequentialIds(), lang: 'grc' });
  const tokens = stream.items.filter(isToken);
  text
    .replace(/-\//gu, '- ')
    .split(/\s+/u)
    .filter((part) => part !== '/')
    .forEach((part, k) => {
      const [, norm] = part.replace(/-$/u, '').split('=');
      if (norm) tokens[k]!.norm = norm;
      if (part.endsWith('-')) tokens[k]!.joinNext = true;
    });
  return stream;
}

const told = (stream: Stream) =>
  stream.items
    .map((item) =>
      isToken(item)
        ? `${item.form}${item.norm === undefined ? '' : `=${item.norm}`}${item.unchecked ? '?' : ''}${item.joinNext ? '-' : ''}`
        : '/',
    )
    .join(' ');

class Typist {
  state: EditorState;
  constructor(text: string, form: Form, options: Partial<ModelOptions> = { twoForms: true }) {
    const model = buildModel(textOf(text), { form, ...options });
    this.state = EditorState.create({
      doc: model.ledger.text,
      extensions: [modelField.init(() => ({ model, ops: [] })), modelExtensions, history()],
    });
  }
  run(spec: TransactionSpec): this {
    this.state = this.state.update(spec).state;
    return this;
  }
  /** The caret at `^` in this text, or this text selected. */
  at(place: string): this {
    const from = this.state.doc.toString().indexOf(place.replace('^', ''));
    const caret = place.indexOf('^');
    return this.run({
      selection: caret < 0 ? { anchor: from, head: from + place.length } : { anchor: from + caret },
    });
  }
  type(text: string): this {
    for (const letter of text) {
      const { from, to } = this.state.selection.main;
      this.run({
        changes: { from, to, insert: letter },
        selection: { anchor: from + letter.length },
        userEvent: 'input.type',
      });
    }
    return this;
  }
  paste(text: string): this {
    const { from, to } = this.state.selection.main;
    return this.run({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.paste',
    });
  }
  back(times = 1): this {
    for (let k = 0; k < times; k++) {
      const { head } = this.state.selection.main;
      this.run({ changes: { from: head - 1, to: head }, userEvent: 'delete.backward' });
    }
    return this;
  }
  do(command: typeof undo): this {
    command({ state: this.state, dispatch: (tr) => (this.state = tr.state) });
    return this;
  }
  get stream(): Stream {
    const { model } = this.state.field(modelField);
    expect(model.misaligned).toBe(false);
    return model.view.stream;
  }
  get told(): string {
    return told(this.stream);
  }
}

describe('a word changed in one form', () => {
  it('is what it was in the other', () => {
    expect(new Typist('τὴν καρδίαν ἔχει', 'written').at('κα^ρδίαν').back().told).toBe(
      'τὴν κρδίαν=καρδίαν? ἔχει',
    );
    expect(new Typist('τὴν ΚΑΡΔΙΑΝ=καρδίαν', 'written').at('^ΚΑ').type('Ι').told).toBe(
      'τὴν ΙΚΑΡΔΙΑΝ=καρδίαν?',
    );
    expect(new Typist('τὴν καρδίαν ἔχει', 'read').at('κα^ρδίαν').back().told).toBe(
      'τὴν καρδίαν=κρδίαν ἔχει',
    );
  });

  it('is so when it is selected and typed over, letter by letter, and when a word is pasted over it', () => {
    const over = (form: Form) => new Typist('τὴν καρδίαν ἔχει', form).at('καρδίαν');
    expect(over('written').type('κρδίαν').told).toBe('τὴν κρδίαν=καρδίαν? ἔχει');
    expect(over('read').type('ψυχήν').told).toBe('τὴν καρδίαν=ψυχήν ἔχει');
    expect(over('written').paste('κρδίαν').told).toBe('τὴν κρδίαν=καρδίαν? ἔχει');
  });

  it('has one form again when the two are the same', () => {
    const typist = new Typist('τὴν καρδίαν', 'written').at('κα^ρδίαν').back();
    expect(typist.type('α').told).toBe('τὴν καρδίαν');
  });

  it('is changed in the only form where the text has one', () => {
    expect(new Typist('τὴν καρδίαν', 'written', {}).at('κα^ρδίαν').back().told).toBe('τὴν κρδίαν');
  });

  it('comes back with undo, and goes with redo', () => {
    const typist = new Typist('τὴν καρδίαν ἔχει', 'written').at('καρδίαν').paste('κρδίαν');
    expect(typist.do(undo).told).toBe('τὴν καρδίαν ἔχει');
    expect(typist.do(redo).told).toBe('τὴν κρδίαν=καρδίαν? ἔχει');
  });
});

describe('a word added', () => {
  it.each(['written', 'read'] as const)(
    'is the same in both forms while it is typed (%s)',
    (form) => {
      const typist = new Typist('τὴν ἔχει', form).at('τὴν^').type(' καδρ').back(2).type('ρδίαν');
      expect(typist.told).toBe('τὴν καρδίαν ἔχει');
      // A slip in the word before is put right in both, as long as the caret has not gone elsewhere.
      expect(typist.type(' οὐ').back(4).type('ς').told).toBe('τὴν καρδίας ἔχει');
    },
  );

  it('is a word like the others once the caret has left it', () => {
    const typist = new Typist('τὴν ἔχει', 'written').at('τὴν^').type(' καρδίαν');
    expect(typist.at('ἔχ^ει').at('κα^ρδίαν').back().told).toBe('τὴν κρδίαν=καρδίαν? ἔχει');
  });

  it('is typed on in both forms after an undo', () => {
    const typist = new Typist('τὴν ἔχει', 'written').at('τὴν^').type(' καρδ').paste('χχ');
    expect(typist.do(undo).type('ίαν').told).toBe('τὴν καρδίαν ἔχει');
  });

  it('is in both forms where it stands in the place of several, or several in its place', () => {
    expect(new Typist('μὲν οὖν ΔΗ=δὴ τί', 'written').at('οὖν ΔΗ').type('γάρ').told).toBe(
      'μὲν γάρ τί',
    );
    expect(new Typist('μὲν γάρ τί', 'read').at('γάρ').paste('οὖν δὴ').told).toBe('μὲν οὖν δὴ τί');
  });

  it('takes nothing from the word it is typed before', () => {
    const typist = new Typist('μὲν ΓΑΡ=γάρ', 'written').at('^ΓΑΡ').type('δὴ ');
    expect(typist.told).toBe('μὲν δὴ ΓΑΡ=γάρ');
  });
});

describe('a word taken away', () => {
  it.each(['written', 'read'] as const)('is gone from both forms (%s)', (form) => {
    expect(new Typist('μὲν γάρ τί', form).at('γάρ ').paste('').told).toBe('μὲν τί');
    // Letter by letter, and another typed in its place.
    expect(new Typist('μὲν γάρ τί', form).at('γάρ^').back(3).type('δὴ').told).toBe('μὲν δὴ τί');
  });
});

describe('a word divided, or two put together', () => {
  it('is so in both forms', () => {
    expect(new Typist('ΕΙΣΥΝ=εἰσύν τί', 'written').at('ΕΙ^ΣΥΝ').type(' ').told).toBe(
      'ΕΙ=εἰ ΣΥΝ=σύν τί',
    );
    expect(new Typist('ΕΙΣΥΝ=εἰσύν τί', 'read').at('εἰ^σύν').type(' ').told).toBe(
      'ΕΙ=εἰ ΣΥΝ=σύν τί',
    );
    expect(new Typist('ΕΙ=εἰ ΣΥΝ=σύν τί', 'written').at('^ΣΥΝ').back().told).toBe('ΕΙΣΥΝ=εἰσύν τί');
    expect(new Typist('ΕΙ=εἰ ΣΥΝ=σύν τί', 'read').at('^σύν').back().told).toBe('ΕΙΣΥΝ=εἰσύν τί');
    expect(new Typist('εἰσύν τί', 'written').at('εἰ^σύν').type(' ').told).toBe('εἰ σύν τί');
  });

  it('keeps the other form whole with the first part, to be checked, where the letters do not correspond', () => {
    expect(new Typist('ΚΑΓΩ=καὶἐγώ τί', 'written').at('Κ^ΑΓΩ').type(' ').told).toBe(
      'Κ=καὶἐγώ? ΑΓΩ τί',
    );
  });

  it('is one word still where a line ends within it, and each part keeps how it reads', () => {
    const typist = new Typist('ΦΙΛΤΑΤΗ=φιλτάτη τί', 'written').at('ΦΙΛ^ΤΑΤΗ');
    const first = typist.stream.items[0]!.id;
    typist.run({
      changes: { from: 3, insert: '\n' },
      selection: { anchor: 4 },
      userEvent: 'input',
      annotations: editIntent.of({ join: first }),
    });
    expect(typist.told).toBe('ΦΙΛ=φιλ- / ΤΑΤΗ=τάτη τί');
    expect(words(typist.stream)[0]!.norm).toBe('φιλτάτη');
  });
});

describe('a part of a divided word changed in one form', () => {
  const read = (typist: Typist) => words(typist.stream).map((word) => word.norm);

  it('leaves the word reading as it did', () => {
    const first = new Typist('φιλ-/τάτη τί', 'written').at('φι^λ').back();
    expect(first.told).toBe('φλ=φιλ?- / τάτη=τάτη τί');
    expect(read(first)).toEqual(['φιλτάτη', 'τί']);
    const second = new Typist('φιλ-/τάτη τί', 'written').at('τά^τη').back();
    expect(read(second)).toEqual(['φιλτάτη', 'τί']);
    const whole = new Typist('ΦΙΛ=φιλτάτη-/ΤΑΤΗ τί', 'written').at('ΤΑ^ΤΗ').back();
    expect(read(whole)).toEqual(['φιλτάτη', 'τί']);
    // Put right again, it reads as it is written, and so does the other part.
    expect(read(first.type('ι'))).toEqual(['φιλτάτη', 'τί']);
  });

  it('changes how that part reads and no other, in the read form', () => {
    const typist = new Typist('φιλ-/τάτη τί', 'read').at('τά^τη').back();
    expect(read(typist)).toEqual(['φιλττη', 'τί']);
    expect(words(typist.stream).map((word) => word.form)).toEqual(['φιλτάτη', 'τί']);
  });

  it('says how the part on the next page reads as well', () => {
    const stream = textOf('φιλ-/τάτη τί');
    const page = stream.items[1]!;
    Object.assign(page, { type: 'page', pageId: 'p2' });
    stream.items.unshift({ kind: 'break', id: 'p', type: 'page', pageId: 'p1' });
    const model = buildModel(stream, { form: 'written', twoForms: true, page: 'p1' });
    const state = EditorState.create({
      doc: model.ledger.text,
      extensions: [modelField.init(() => ({ model, ops: [] })), modelExtensions],
    });
    const after = state.update({ changes: { from: 1, to: 2 } }).state.field(modelField);
    const next = stream.items.find((i): i is Token => isToken(i) && i.form === 'τάτη')!;
    expect(after.ops).toContainEqual({ t: 'set', id: next.id, fields: { norm: 'τάτη' } });
  });
});

describe('whatever is done', () => {
  it('is undone and redone in both forms, and no word reads otherwise for a letter typed in the other', () => {
    const start = 'ΜΕΝ=μέν ὦ φιλ-/τάτη ΓΥ=γυ-/ΝΑΙ=ναι ΦΙΛ=φιλτάτη-/ΤΑΤΗ τί';
    for (let seed = 1; seed <= Number(process.env.UNDO_SEEDS ?? 60); seed++) {
      let n = seed;
      const pick = (most: number) => {
        n = (n * 1103515245 + 12345) % 2147483648;
        return Math.floor((n / 2147483648) * most);
      };
      const form: Form = pick(2) ? 'written' : 'read';
      const typist = new Typist(start, form);
      const first = typist.told;
      const caret = () => typist.run({ selection: { anchor: pick(typist.state.doc.length + 1) } });
      for (let k = 0; k < 12; k++) {
        caret();
        const { head } = typist.state.selection.main;
        const on = typist.state.doc.sliceString(head - 1, head + 1);
        const inWord = /^\p{L}\p{L}$/u.test(on);
        const other = () =>
          words(typist.stream).map((word) => (form === 'written' ? word.norm : word.form));
        const before = other();
        // The words typed last have been left: what is put right in them is put right in both forms.
        const left = typist.state.field(modelField).model.fresh.size === 0;
        const what = pick(5);
        if (what === 0 && inWord) {
          typist.type('α');
          if (left) expect(other(), `seed ${seed}`).toEqual(before);
        } else if (what === 1) typist.type(' νῦν ');
        else if (what === 2 && head > 0) typist.back();
        else if (what === 3) typist.do(undo);
        else if (inWord) typist.type(' ');
        void typist.stream;
      }
      // After something typed there is nothing left to redo.
      const last = typist.type('ω').told;
      while (undoDepth(typist.state) > 0) typist.do(undo);
      expect(typist.told, `seed ${seed}`).toBe(first);
      while (redoDepth(typist.state) > 0) typist.do(redo);
      expect(typist.told, `seed ${seed}`).toBe(last);
    }
  });
});
