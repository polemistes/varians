/**
 * The beginning of a segment when words are deleted, replaced or joined: it
 * goes to the next word, never to one before it, so that no word left in the
 * text changes segment.
 */
import { describe, expect, it } from 'vitest';
import { ChangeSet, EditorState, Text, type Transaction } from '@codemirror/state';
import { history, redo, undo } from '@codemirror/commands';
import {
  applyOps,
  isBreak,
  segmentRuns,
  sequentialIds,
  type Break,
  type Item,
  type Op,
  type Stream,
  type Token,
} from '@varians/core';
import { reconcile, render } from './bridge.ts';
import { buildModel, reconcileModel } from './model.ts';
import { insertionOps, planInsertion } from './selection.ts';
import { modelExtensions, modelField } from './state.ts';

/** A text from a picture: `|2` begins segment 2 with the next word, `/` breaks the line, `//p` begins page p. */
function textOf(picture: string): Stream {
  const ids = sequentialIds('t');
  const items: Item[] = [];
  let segment: string | undefined;
  for (const part of picture.split(' ')) {
    if (part.startsWith('|')) segment = part.slice(1);
    else if (part === '/') items.push({ kind: 'break', id: ids(), type: 'line' });
    else if (part.startsWith('//'))
      items.push({ kind: 'break', id: ids(), type: 'page', pageId: part.slice(2) });
    else {
      items.push({
        kind: 'token',
        id: ids(),
        form: part,
        ...(segment ? { segment: { segmentId: segment } } : {}),
      });
      segment = undefined;
    }
  }
  return { items };
}

function pictureOf(stream: Stream): string {
  return stream.items
    .map((item) => {
      if (isBreak(item)) return item.type === 'page' ? `//${(item as Break).pageId}` : '/';
      return `${item.segment ? `|${item.segment.segmentId} ` : ''}${item.kind === 'token' ? item.form : item.type}`;
    })
    .join(' ');
}

/** The picture after `find` in the text shown is replaced by `instead`. */
function after(picture: string, find: string, instead = ''): string {
  const stream = textOf(picture);
  const ledger = render(stream, 'written');
  const from = ledger.text.indexOf(find);
  if (from < 0) throw new Error(`no ${find}`);
  const changes = ChangeSet.of(
    { from, to: from + find.length, insert: instead },
    ledger.text.length,
  );
  const r = reconcile(stream, ledger, changes, 'written', { ids: sequentialIds('n') });
  // The operations say the same as the stream they give.
  expect(applyOps(stream, r.ops).stream).toEqual(r.stream);
  return pictureOf(r.stream);
}

describe('the beginning of a segment', () => {
  const line = '|1 gamma delta |2 epsilon zeta';

  it('goes to the next word when the first word is deleted, whatever space goes with it', () => {
    expect(after(line, 'epsilon ')).toBe('|1 gamma delta |2 zeta');
    expect(after(line, ' epsilon')).toBe('|1 gamma delta |2 zeta');
    expect(after(line, 'epsilon')).toBe('|1 gamma delta |2 zeta');
    // Also where the words before it are of no segment.
    expect(after('gamma delta |2 epsilon zeta', 'epsilon ')).toBe('gamma delta |2 zeta');
  });

  it('goes to the next line, where the deleted word ended its own', () => {
    expect(after('|1 gamma |2 delta / epsilon / zeta', 'delta')).toBe(
      '|1 gamma / |2 epsilon / zeta',
    );
    expect(after('|1 gamma |2 delta / epsilon zeta', ' delta\nepsilon')).toBe('|1 gamma |2 zeta');
    expect(after('|1 gamma |2 delta / epsilon zeta', 'gamma delta\n')).toBe('|2 epsilon zeta');
  });

  it('is gone with the segment, when all its words are deleted', () => {
    expect(after('|1 gamma |2 delta |3 epsilon', 'delta ')).toBe('|1 gamma |3 epsilon');
    expect(after('|1 gamma |2 delta epsilon', ' delta epsilon')).toBe('|1 gamma');
    expect(after('|1 gamma |2 delta / |3 epsilon', 'delta')).toBe('|1 gamma / |3 epsilon');
  });

  it('is the last of several deleted at once, whose words are left', () => {
    expect(after('|1 a b |2 c |3 d e |4 f', 'b c d ')).toBe('|1 a |3 e |4 f');
    expect(after('|1 a b |2 c d |3 e', 'a b c ')).toBe('|2 d |3 e');
  });

  it('stays with the word that takes the place of the first', () => {
    expect(after(line, 'epsilon', 'omega')).toBe('|1 gamma delta |2 omega zeta');
    expect(after(line, 'epsilon zeta', 'omega')).toBe('|1 gamma delta |2 omega');
    // Words put in the place of the end of one segment and the beginning of the next.
    expect(after(line, 'delta epsilon', 'omega')).toBe('|1 gamma omega |2 zeta');
    expect(after(line, 'delta epsilon', 'omega psi')).toBe('|1 gamma omega |2 psi zeta');
  });

  it('goes to the next word when the first is joined to the word before it, and to no other', () => {
    expect(after(line, 'delta epsilon', 'deltaepsilon')).toBe('|1 gamma deltaepsilon |2 zeta');
    expect(after('a |2 b c d', 'a b', 'ab')).toBe('ab |2 c d');
  });

  it('is not mistaken where the same word stands on both sides of it', () => {
    expect(after('|1 et |2 et arma', 'et ')).toBe('|2 et arma');
    expect(after('|1 cano et |2 et arma', 'et ')).toBe('|1 cano |2 et arma');
  });

  it('leaves every other word in its segment, whatever is deleted', () => {
    // A fixed sequence of numbers, so that a failure can be run again.
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    for (let round = 0; round < 400; round++) {
      let picture = '';
      let segment = 0;
      for (let k = 0; k < 12; k++) {
        if (random(3) === 0) picture += `|${++segment} `;
        picture += `${'abc'[random(3)]} `;
        if (k < 11 && random(4) === 0) picture += '/ ';
      }
      const stream = textOf(picture.trim());
      const ledger = render(stream, 'written');
      const words = ledger.spans.filter((s) => s.kind === 'token');
      const first = random(words.length);
      const last = Math.min(words.length - 1, first + random(5));
      const [from, to] = [words[first]!.from, words[last]!.to];
      const changes = ChangeSet.of({ from, to }, ledger.text.length);
      const r = reconcile(stream, ledger, changes, 'written', { ids: sequentialIds('n') });
      const segments = (s: Stream) =>
        segmentRuns(s).flatMap((run) =>
          s.items
            .slice(run.from, run.to)
            .flatMap((item) =>
              item.kind === 'token' ? [`${item.form}${run.segmentId ?? ''}`] : [],
            ),
        );
      const expected = segments(stream);
      expected.splice(first, last - first + 1);
      expect(segments(r.stream), `${picture} without words ${first} to ${last}`).toEqual(expected);
    }
  });
});

describe('what is put in before the first word of a segment', () => {
  /** The picture after `text` is typed at the place marked by `^` in the picture's own text. */
  function typed(picture: string, before: string, text: string): string {
    const stream = textOf(picture);
    const ledger = render(stream, 'written');
    const at = ledger.text.indexOf(before.replace('^', '')) + before.indexOf('^');
    const changes = ChangeSet.of({ from: at, insert: text }, ledger.text.length);
    const r = reconcile(stream, ledger, changes, 'written', { ids: sequentialIds('n') });
    expect(applyOps(stream, r.ops).stream).toEqual(r.stream);
    // Undone, the segment begins where it did.
    expect(applyOps(r.stream, applyOps(stream, r.ops).reverse).stream).toEqual(stream);
    return pictureOf(r.stream);
  }

  it('is in the segment, when words are put in', () => {
    expect(typed('|1 alpha / |2 beta', '^beta', 'name ')).toBe('|1 alpha / |2 name beta');
    expect(typed('|1 alpha |2 beta', '^beta', 'a name ')).toBe('|1 alpha |2 a name beta');
    expect(typed('|2 beta', '^beta', 'name ')).toBe('|2 name beta');
  });

  it('is in the segment before, when it is put in after the last word of that one', () => {
    expect(typed('|1 alpha |2 beta', 'alpha^', ' omega')).toBe('|1 alpha omega |2 beta');
    expect(typed('|1 alpha / |2 beta', 'alpha^', ' omega')).toBe('|1 alpha omega / |2 beta');
  });

  it('leaves the beginning where it is, when it goes on lines of its own above', () => {
    expect(typed('|1 alpha / |2 beta', '^beta', 'omega\n')).toBe('|1 alpha / omega / |2 beta');
  });

  /** The picture after an object is put in at the place marked by `^`. */
  function noted(picture: string, before: string): string {
    const stream = textOf(picture);
    const ledger = render(stream, 'written');
    const at = ledger.text.indexOf(before.replace('^', '')) + before.indexOf('^');
    const byId = new Map(stream.items.map((item) => [item.id, item] as const));
    const plan = planInsertion(ledger, byId, 'written', at, 'object');
    const note = { kind: 'object', id: 'o', type: 'note' } as const;
    const ops = insertionOps(plan, note, byId, sequentialIds('n'));
    const applied = applyOps(stream, ops);
    expect(applyOps(applied.stream, applied.reverse).stream).toEqual(stream);
    return pictureOf(applied.stream);
  }

  it('is in the segment, when an object is put in', () => {
    expect(noted('|1 alpha / |2 beta', '^beta')).toBe('|1 alpha / |2 note beta');
    expect(noted('|1 alpha |2 beta', '^beta')).toBe('|1 alpha |2 note beta');
    expect(noted('|1 alpha |2 beta', 'alpha^')).toBe('|1 alpha note |2 beta');
    expect(noted('|1 alpha / |2 beta', 'alpha^')).toBe('|1 alpha note / |2 beta');
    expect(noted('|1 alpha / |2 beta', 'be^ta')).toBe('|1 alpha / |2 be note ta');
  });

  it('gives the beginning back when it is deleted', () => {
    const stream = textOf('|1 alpha / |2 beta');
    const byId = new Map(stream.items.map((item) => [item.id, item] as const));
    const plan = planInsertion(render(stream, 'written'), byId, 'written', 6, 'object');
    const note = { kind: 'object', id: 'o', type: 'note' } as const;
    const noted = applyOps(stream, insertionOps(plan, note, byId, sequentialIds('n'))).stream;
    const ledger = render(noted, 'written');
    const changes = ChangeSet.of({ from: 6, to: 8 }, ledger.text.length);
    expect(pictureOf(reconcile(noted, ledger, changes, 'written').stream)).toBe(
      '|1 alpha / |2 beta',
    );
  });
});

describe('letters typed directly before a word', () => {
  const word: Token = {
    kind: 'token',
    id: 'b',
    form: 'χαιρ',
    norm: 'χαῖρʼ',
    marks: [{ kind: 'unclear', from: 0, to: 1 }],
    segment: { segmentId: '6' },
  };
  const { segment: _segment, ...bare } = word;
  const before: Item[] = [
    { kind: 'token', id: 'a', form: 'αβ', lang: 'grc' },
    { kind: 'break', id: 'l', type: 'line' },
  ];

  /** The items after characters are typed one by one at a place, `<` taking the one before away. */
  function type(form: 'written' | 'read', at: number, keys: string): Item[] {
    let model = buildModel({ items: [...before, word] }, { form });
    let doc = model.ledger.text;
    const ids = sequentialIds('n');
    for (const key of keys) {
      const back = key === '<';
      const change = back ? { from: at - 1, to: at } : { from: at, insert: key };
      const changes = ChangeSet.of(change, doc.length);
      doc = changes.apply(Text.of(doc.split('\n'))).toString();
      at += back ? -1 : 1;
      const r = reconcileModel(model, changes, doc, undefined, ids);
      expect(applyOps(r.model.view.stream, r.reverse).stream).toEqual(model.view.stream);
      model = r.model;
      expect(model.misaligned).toBe(false);
    }
    return model.view.stream.items;
  }

  it('are a word of their own after a space, and the word keeps its forms and features', () => {
    const name = { kind: 'token', id: 'n1', lang: 'grc', form: 'λυ', segment: word.segment };
    expect(type('written', 3, 'λυ ')).toEqual([...before, name, bare]);
    expect(type('read', 3, 'λυ ')).toEqual([...before, name, bare]);
    expect(type('written', 3, 'λο<υ ')).toEqual([...before, name, bare]);
    expect(type('written', 3, 'λυ\n')).toEqual([
      ...before,
      name,
      { kind: 'break', id: 'n2', type: 'line' },
      bare,
    ]);
  });

  it('are letters of the word without one', () => {
    expect(type('written', 3, 'λυ').at(-1)).toMatchObject({ id: 'b', form: 'λυχαιρ' });
    // Taken away again, or followed by a change of the word itself.
    expect(type('written', 3, 'λ<').at(-1)).toMatchObject({ id: 'b', form: 'χαιρ' });
    expect(type('written', 7, 'ε ').at(-1)).toMatchObject({ id: 'b', form: 'χαιρε' });
  });
});

describe('the beginning of a segment on a page shown alone', () => {
  /** An editor on one page of a text, with what the whole text becomes. */
  function editor(picture: string, page: string) {
    let whole = textOf(picture);
    const model = buildModel(whole, { form: 'written', page });
    let state = EditorState.create({
      doc: model.ledger.text,
      extensions: [modelField.init(() => ({ model, ops: [] })), modelExtensions, history()],
    });
    const take = (tr: Transaction) => {
      state = tr.state;
      const ops: Op[] = state.field(modelField).ops;
      whole = applyOps(whole, ops).stream;
    };
    return {
      remove(find: string) {
        const from = state.doc.toString().indexOf(find);
        take(state.update({ changes: { from, to: from + find.length } }));
      },
      run: (command: typeof undo) => command({ state, dispatch: take }),
      whole: () => pictureOf(whole),
    };
  }

  it('goes to the next page when the segment goes on there, and comes back with undo', () => {
    const picture = '//p |1 alpha |2 beta //q gamma |3 delta';
    const e = editor(picture, 'p');
    e.remove(' beta');
    expect(e.whole()).toBe('//p |1 alpha //q |2 gamma |3 delta');
    e.run(undo);
    expect(e.whole()).toBe(picture);
    e.run(redo);
    expect(e.whole()).toBe('//p |1 alpha //q |2 gamma |3 delta');
    // The next page begins with a segment now: what else is deleted here does not reach it.
    e.remove('alpha');
    expect(e.whole()).toBe('//p //q |2 gamma |3 delta');
    e.run(undo);
    e.run(undo);
    expect(e.whole()).toBe(picture);
  });

  it('is gone where the next page begins with another', () => {
    const e = editor('//p |1 alpha |2 beta //q |3 gamma', 'p');
    e.remove(' beta');
    expect(e.whole()).toBe('//p |1 alpha //q |3 gamma');
  });

  it('is undone within the page as well', () => {
    const picture = '//p |1 alpha |2 beta gamma //q delta';
    const e = editor(picture, 'p');
    e.remove('beta ');
    expect(e.whole()).toBe('//p |1 alpha |2 gamma //q delta');
    e.run(undo);
    expect(e.whole()).toBe(picture);
  });
});
