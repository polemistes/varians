/**
 * Undo and redo in an edition: what is typed, and what is done to the whole
 * text (a reading, a conjecture or the absence of words adopted, a witness's
 * present reading taken, lines moved, a language set, a segment begun, a
 * speaker put in) are steps of one history, each taken back and made again
 * exactly, in whatever order they came, also when the text has been saved and
 * when someone else has changed it meanwhile.
 *
 * The editor itself needs a browser; `Edition` below does with its
 * transactions what `VariansEditor` does.
 */
import { describe, expect, it } from 'vitest';
import { EditorState, Transaction, type TransactionSpec } from '@codemirror/state';
import { history, isolateHistory, redo, undo, undoDepth } from '@codemirror/commands';
import {
  applyOps,
  collate,
  fromText,
  sequentialIds,
  units,
  type Id,
  type Op,
  type Stream,
  type Token,
} from '@varians/core';
import { opsForAttachment, opsForReading } from '../edition/adopt-client.ts';
import { speakerOps } from '../edition/speakers.ts';
import { moveLinesOps, takeCurrentOps } from '../edition/workspace.ts';
import { minimalChange } from './align.ts';
import { OBJECT_CHAR, spanOf } from './bridge.ts';
import { buildModel, type ModelOptions } from './model.ts';
import { DocumentSession, type SaveResponse } from './session.ts';
import { claimTypedWords } from './sources.ts';
import {
  changedElsewhere,
  modelExtensions,
  modelField,
  overwrites,
  setModel,
  wholeEdit,
} from './state.ts';
import { mayApply, type Step } from './steps.ts';
import { tidyingOf, tidyPlaces } from './tidy.ts';

const OPTIONS: ModelOptions = { form: 'written', lineation: 'verse' };

/** The text of an edition with its history, as the editor keeps it. */
class Edition {
  state: EditorState;
  /** The steps told of by name, as they were made and taken back. */
  told: string[] = [];
  /** What the parent is given after every edit. */
  onops: (ops: Op[], next: Stream) => void = () => {};

  constructor(public whole: Stream) {
    const model = buildModel(whole, OPTIONS);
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

  dispatch(spec: TransactionSpec | Transaction): void {
    const tr = spec instanceof Transaction ? spec : this.state.update(spec);
    this.state = tr.state;
    const before = tr.startState.field(modelField);
    const after = tr.state.field(modelField);
    let rebuild = false;
    if (after !== before) {
      if (after.ops.length) this.emit(after.ops);
      for (const edit of after.whole ?? []) {
        if (!overwrites(tr, this.whole, edit)) this.emit(edit.ops, edit.step);
        rebuild = true;
      }
    }
    if (rebuild || after.model.misaligned) this.resync();
    // As the view does, once the caret has left the place of a deleted word.
    const tidying = tidyingOf(this.state);
    if (tidying) this.dispatch(tidying);
  }

  private emit(ops: Op[], step?: Step): void {
    this.whole = applyOps(this.whole, ops).stream;
    if (step) this.told.push(`${step.undone ? '-' : '+'}${step.name}`);
    this.onops(ops, this.whole);
  }

  private resync(): void {
    const doc = this.state.doc.toString();
    const aligned = buildModel(this.whole, OPTIONS, doc);
    if (!aligned.misaligned) {
      this.dispatch({ effects: setModel.of(aligned) });
      return;
    }
    const canonical = buildModel(this.whole, OPTIONS);
    this.dispatch({
      changes: minimalChange(doc, canonical.ledger.text) ?? undefined,
      effects: setModel.of(canonical),
      annotations: [Transaction.addToHistory.of(false), Transaction.remote.of(true)],
    });
  }

  applyWhole(ops: Op[], step?: string): void {
    if (ops.length === 0) return;
    const applied = applyOps(this.whole, ops);
    const text = buildModel(applied.stream, OPTIONS).ledger.text;
    this.dispatch({
      changes: minimalChange(this.state.doc.toString(), text) ?? undefined,
      effects: wholeEdit.of({
        ops,
        reverse: applied.reverse,
        ...(step ? { step: { name: step, undone: false } } : {}),
      }),
      annotations: [Transaction.userEvent.of('move'), isolateHistory.of('full')],
    });
  }

  /** Someone else's change comes in. */
  takeIn(next: Stream, ids: Id[]): void {
    this.dispatch({ effects: changedElsewhere.of(ids) });
    this.whole = next;
    this.resync();
  }

  type(from: number, to: number, insert: string): void {
    this.dispatch({ changes: { from, to, insert }, userEvent: insert ? 'input.type' : 'delete' });
  }

  /** Delete a word as after a double click on it: the caret stands where it was. */
  remove(id: Id): void {
    const { from, to } = spanOf(this.state.field(modelField).model.ledger, id)!;
    const selection = { anchor: from };
    this.dispatch({ changes: { from, to }, selection, userEvent: 'delete.selection' });
  }

  /** Put the caret somewhere: out of the place of a deleted word, that place is tidied. */
  caret(at: number): void {
    const anchor = Math.min(at, this.state.doc.length);
    this.dispatch({ selection: { anchor }, userEvent: 'select' });
  }

  /** Type at the end of a word, or over it. */
  typeAt(id: Id, insert: string, over = false): void {
    const span = spanOf(this.state.field(modelField).model.ledger, id)!;
    this.type(over ? span.from : span.to, span.to, insert);
  }

  private run(command: typeof undo): boolean {
    return command({ state: this.state, dispatch: (tr: Transaction) => this.dispatch(tr) });
  }
  undo = () => this.run(undo);
  redo = () => this.run(redo);

  /** The text shown, without the spaces that stand for nothing. */
  get text(): string {
    return plain(this.state.doc.toString());
  }
}

const plain = (text: string) =>
  text
    .replaceAll(OBJECT_CHAR, ` ${OBJECT_CHAR} `)
    .replace(/ +/gu, ' ')
    .replace(/ ?\n ?/gu, '\n')
    .trim();
/** What the editor would show of a text opened anew. */
const shown = (stream: Stream) => plain(buildModel(stream, OPTIONS).ledger.text);

const LINES = [
  'τί δʼ ἂν γυναῖκες',
  'ἢ λαμπρόν αἳ καθήμεθα',
  'καὶ κεκαλλωπισμέναι',
  'ταῦτʼ αὐτὰ γάρ',
];

/** Four verses, each a segment, every word taken from the witness V. */
function verses(): Stream {
  const ids = sequentialIds('e');
  const items: Stream['items'] = [];
  LINES.forEach((line, k) => {
    if (k > 0) items.push({ kind: 'break', id: ids(), type: 'line' });
    fromText(line, { lang: 'grc', ids }).items.forEach((item, n) => {
      const token = item as Token;
      token.source = { kind: 'witness', transcriptionId: 'V', tokenIds: [`v${token.id}`] };
      if (n === 0) token.segment = { segmentId: `s${k}` };
      items.push(token);
    });
  });
  return { items };
}

/** The words of a text that stand in a segment, compared with those a witness has there. */
function place(stream: Stream, segmentId: string, reads: string) {
  const from = stream.items.findIndex(
    (item) => item.kind !== 'break' && item.segment?.segmentId === segmentId,
  );
  if (from < 0) return null;
  const rest = stream.items.slice(from + 1);
  const length = rest.findIndex((item) => item.kind !== 'break' && item.segment);
  const baseUnits = units(stream, from, length < 0 ? stream.items.length : from + 1 + length);
  const witness = fromText(reads, { lang: 'grc', ids: sequentialIds('r') });
  const collation = collate({ id: 'E', siglum: 'ed.', units: baseUnits }, [
    { id: 'R', siglum: 'R', units: units(witness, 0, witness.items.length) },
  ]);
  return { segmentId, collation, baseUnits, attachments: {} };
}

/** Adopting what R has at the first variant of a segment. */
function adoptR(stream: Stream, segmentId: string, reads: string): Op[] {
  const at = place(stream, segmentId, reads);
  const site = at?.collation.sites.find((x) => x.readings.some((r) => !r.base));
  if (!at || !site) return [];
  return opsForReading(stream, at, site, site.readings.find((r) => !r.base)!, 'R');
}

/** Adopting a conjecture on a word: a substitution, or that the word is not genuine. */
function adoptConjecture(stream: Stream, id: Id, kind: 'substitution' | 'deletion'): Op[] {
  const token = stream.items.find((item) => item.id === id) as Token;
  const site = {
    index: -1,
    columnFrom: 0,
    columnTo: 0,
    baseFrom: 0,
    baseTo: 1,
    readings: [],
    kind: 'textual' as const,
  };
  const segment = {
    segmentId: 's',
    collation: { sites: [site] } as never,
    baseUnits: [{ tokenIds: [id], text: token.form } as never],
    attachments: {},
  };
  return opsForAttachment(stream, segment, site, {
    kind: 'conjecture',
    id: 'c1',
    text: kind === 'deletion' ? '' : 'σκῆνος ἄλλο',
    name: 'Bentley',
    conjectureKind: kind,
  });
}

const wordAt = (stream: Stream, n: number) => {
  const words = stream.items.filter((item): item is Token => item.kind === 'token');
  return words[n % words.length]!;
};

describe('a step of the whole text', () => {
  it('is taken back and made again as typing is, the last thing done first', () => {
    const e = new Edition(verses());
    const start = e.whole;
    e.typeAt('e4', 'X');
    const typed = e.whole;
    e.applyWhole(adoptR(e.whole, 's1', 'ἢ λαμπρόν αἳ ἐξηνθισμέναι'), 'reading');
    expect(e.text).toContain('αἳ ἐξηνθισμέναι');
    const adopted = e.whole;
    e.applyWhole(moveLinesOps(e.whole, ['e11'], -1));
    expect(e.text.split('\n')[1]).toBe('καὶ κεκαλλωπισμέναι');
    const moved = e.whole;

    e.undo();
    expect(e.whole).toEqual(adopted);
    e.undo();
    expect(e.whole).toEqual(typed);
    expect(e.text).toContain('αἳ καθήμεθα');
    e.undo();
    expect(e.whole).toEqual(start);
    expect(e.undo()).toBe(false);
    e.redo();
    e.redo();
    expect(e.whole).toEqual(adopted);
    e.redo();
    expect(e.whole).toEqual(moved);
    expect(e.text).toBe(shown(moved));
  });

  it('is told of by its name each time it is made and taken back, and by no other', () => {
    const e = new Edition(verses());
    e.applyWhole(adoptR(e.whole, 's1', 'ἢ λαμπρόν'), 'absence');
    e.typeAt('e1', 'x');
    e.applyWhole(moveLinesOps(e.whole, ['e1'], 1));
    e.applyWhole(adoptConjecture(e.whole, 'e2', 'deletion'), 'deletion');
    expect(e.told).toEqual(['+absence', '+deletion']);
    for (let k = 0; k < 4; k++) e.undo();
    expect(e.told).toEqual(['+absence', '+deletion', '-deletion', '-absence']);
    e.redo();
    expect(e.told.at(-1)).toBe('+absence');
    // Something new done, what was taken back is gone.
    e.typeAt('e1', 'y');
    expect(e.redo()).toBe(false);
    e.undo();
    e.undo();
    expect(e.told.slice(-2)).toEqual(['+absence', '-absence']);
    expect(e.whole).toEqual(verses());
  });

  it('gives back every step in every order of making them, undone and redone', () => {
    // A small generator of its own, so that a failure can be made again.
    const random = (seed: number) => () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    let made = 0;
    for (let seed = 1; seed <= Number(process.env.UNDO_SEEDS ?? 60); seed++) {
      const next = random(seed);
      const pick = (n: number) => Math.floor(next() * n);
      const e = new Edition(verses());
      const ids = sequentialIds(`n${seed}-`);
      /** The text at each depth of the history. */
      const past = [e.whole];
      /** Letters typed one after the other are one step, and what a deleted word leaves goes with it. */
      const note = () => {
        past.length = undoDepth(e.state);
        past.push(e.whole);
      };
      const acts: (() => void)[] = [
        () => e.typeAt(wordAt(e.whole, pick(20)).id, 'ν'),
        () => e.typeAt(wordAt(e.whole, pick(20)).id, 'καί τι', true),
        () => e.typeAt(wordAt(e.whole, pick(20)).id, ' νῦν'),
        () => e.typeAt(wordAt(e.whole, pick(20)).id, '\n'),
        () => {
          const { length } = e.state.doc;
          const from = pick(length);
          e.type(from, Math.min(length, from + 1 + pick(9)), '');
        },
        () => e.remove(wordAt(e.whole, pick(20)).id),
        () => {
          e.remove(wordAt(e.whole, pick(20)).id);
          note();
          e.caret(pick(e.state.doc.length));
        },
        () => e.caret(pick(e.state.doc.length)),
        () => {
          const { head } = e.state.selection.main;
          e.type(head, head, 'ν');
        },
        () => e.applyWhole(adoptR(e.whole, `s${pick(4)}`, 'ἢ λαμπρὸς γάρ'), 'reading'),
        () => e.applyWhole(adoptR(e.whole, `s${pick(4)}`, 'γυναῖκες'), 'reading'),
        () => {
          const { id } = wordAt(e.whole, pick(20));
          const kind = pick(2) ? 'substitution' : 'deletion';
          e.applyWhole(adoptConjecture(e.whole, id, kind), 'conjecture');
        },
        () => {
          const { id } = wordAt(e.whole, pick(20));
          e.applyWhole(takeCurrentOps(e.whole, { tokenId: id, now: 'ὡς νῦν' }, ids));
        },
        () => e.applyWhole(moveLinesOps(e.whole, [wordAt(e.whole, pick(20)).id], pick(2) ? 1 : -1)),
        () =>
          e.applyWhole(
            [wordAt(e.whole, pick(20)), wordAt(e.whole, pick(20))].map((word) => ({
              t: 'set',
              id: word.id,
              fields: { lang: pick(2) ? 'la' : null },
            })),
          ),
        () => {
          const { id } = wordAt(e.whole, pick(20));
          e.applyWhole([{ t: 'set', id, fields: { segment: { segmentId: 's9' } } }]);
        },
        () => {
          const { id } = wordAt(e.whole, pick(20));
          e.applyWhole(speakerOps(e.whole, { kind: 'before', id }, 'Λυσιστράτη', ids));
        },
      ];
      const check = () => {
        const depth = undoDepth(e.state);
        expect(e.whole, `seed ${seed}, depth ${depth}`).toEqual(past[depth]);
        expect(e.text).toBe(shown(e.whole));
      };
      for (let k = 0; k < 30; k++) {
        const what = next();
        if (what < 0.25) {
          e.undo();
          check();
        } else if (what < 0.4) {
          e.redo();
          check();
        } else {
          if (!e.whole.items.some((item) => item.kind === 'token')) break;
          const before = [e.whole, undoDepth(e.state)];
          acts[pick(acts.length)]!();
          if (e.whole === before[0] && undoDepth(e.state) === before[1]) continue;
          made++;
          note();
        }
      }
      while (e.undo()) check();
      expect(e.whole).toEqual(verses());
      while (e.redo()) check();
      expect(e.whole).toEqual(past[undoDepth(e.state)]);
    }
    expect(made).toBeGreaterThan(500);
  });
});

describe('the source of a word that is typed over', () => {
  const sourceOf = (e: Edition, id: Id) =>
    (e.whole.items.find((item) => item.id === id) as Token).source?.kind;

  it('is the editor, and its witness again when the typing is undone', () => {
    const e = new Edition(verses());
    e.typeAt('e4', 'ς');
    expect(sourceOf(e, 'e4')).toBe('editor');
    e.undo();
    expect(e.whole).toEqual(verses());
    e.redo();
    expect(sourceOf(e, 'e4')).toBe('editor');
  });

  it('is its witness still, when another word is typed directly before it', () => {
    const e = new Edition(verses());
    const at = spanOf(e.state.field(modelField).model.ledger, 'e6')!.from;
    e.type(at, at, 'ὦ');
    expect(sourceOf(e, 'e6')).toBe('editor');
    e.type(at + 1, at + 1, ' ');
    expect(e.text).toContain('ὦ ἢ λαμπρόν');
    expect(sourceOf(e, 'e6')).toBe('witness');
  });

  it('is no matter in a transcript, whose words have none', () => {
    const model = buildModel(verses(), { form: 'written' });
    expect(model.lineation).toBeNull();
  });
});

describe('someone else’s change', () => {
  const set = (id: Id, form: string): Op => ({ t: 'set', id, fields: { form } });

  it('is taken into the text and is no step of the history', () => {
    const e = new Edition(verses());
    e.typeAt('e4', 'X');
    e.takeIn(applyOps(e.whole, [set('e14', 'οὗτος')]).stream, ['e14']);
    expect(e.text).toContain('οὗτος');
    e.undo();
    expect(e.text).toBe(LINES.join('\n').replace('ταῦτʼ', 'οὗτος'));
    expect(e.undo()).toBe(false);
    e.redo();
    expect(e.text).toContain('γυναῖκεςX');
    expect(e.text).toContain('οὗτος');
  });

  it('is not undone with a step that changed the same words, which is passed over', () => {
    const e = new Edition(verses());
    e.typeAt('e1', 'x');
    const reading = adoptR(e.whole, 's1', 'ἢ λαμπρόν αἳ ἐξηνθισμέναι');
    e.applyWhole(reading, 'reading');
    const word = e.whole.items.find((x) => x.kind === 'token' && x.form === 'ἐξηνθισμέναι')!;
    e.typeAt('e4', 'X');
    // Another corrects the word adopted, and the one typed over.
    const theirs = [set(word.id, 'ἐξηνθισμένη'), set('e4', 'γυνή')];
    e.takeIn(applyOps(e.whole, theirs).stream, [word.id, 'e4']);
    const now = e.text;
    e.undo();
    expect(e.text).toBe(now);
    e.undo();
    expect(e.text).toBe(now);
    expect(e.told).toEqual(['+reading']);
    // The step before them touched nothing of theirs.
    e.undo();
    expect(e.text).toBe(now.replace('τίx', 'τί'));
    // Made again, none of them overwrites it either.
    while (e.redo());
    expect(e.text).toBe(now);
    expect(e.told).toEqual(['+reading']);
    expect(e.text).toBe(shown(e.whole));
  });

  it('leaves the steps made after it free, on the same words too', () => {
    const e = new Edition(verses());
    e.takeIn(applyOps(e.whole, [set('e4', 'γυνή')]).stream, ['e4']);
    e.typeAt('e4', 'X');
    expect(e.text).toContain('γυνήX');
    e.undo();
    expect(e.text).not.toContain('γυνήX');
    expect(e.text).toContain('γυνή');
  });

  it('may be about another field of the same word, or its neighbours, and nothing is lost', () => {
    const e = new Edition(verses());
    e.typeAt('e4', 'X');
    const lang: Op = { t: 'set', id: 'e4', fields: { lang: 'la' } };
    e.takeIn(applyOps(e.whole, [lang]).stream, ['e4']);
    e.undo();
    const token = e.whole.items.find((item) => item.id === 'e4') as Token;
    expect([token.form, token.lang]).toEqual(['γυναῖκες', 'la']);

    // A word typed after one that another has deleted since can still be taken back.
    const f = new Edition(verses());
    f.typeAt('e3', ' νῦν');
    f.takeIn(applyOps(f.whole, [{ t: 'delete', ids: ['e3'] }]).stream, ['e3']);
    expect(f.text).toContain('δʼ νῦν γυναῖκες');
    f.undo();
    expect(f.text).toContain('δʼ γυναῖκες');
  });

  it('is asked about only where it touches the step', () => {
    const stream = verses();
    const edit = { ops: [set('e1', 'a')], reverse: [set('e1', 'b')] };
    expect(mayApply(stream, edit, new Set())).toBe(true);
    expect(mayApply(stream, edit, new Set(['e2']))).toBe(true);
    // e1 is neither what the step left (b) nor what it would put back.
    expect(mayApply(stream, edit, new Set(['e1']))).toBe(false);
    expect(
      mayApply(stream, { ops: [set('e1', 'a')], reverse: [set('e1', 'τί')] }, new Set(['e1'])),
    ).toBe(true);
    expect(
      mayApply(stream, { ops: [set('gone', 'a')], reverse: [set('gone', 'b')] }, new Set(['gone'])),
    ).toBe(false);
  });
});

describe('undo and the saving of the text', () => {
  /** An edition whose changes go to a server that holds the text, as the edition editor's do. */
  function served(answer?: (body: { fromVersion: number; ops: Op[] }) => SaveResponse | null) {
    const e = new Edition(verses());
    const server = { stream: verses(), version: 0 };
    const session = new DocumentSession(
      { content: e.whole, version: 0 },
      async (body) => {
        const given = answer?.(body);
        if (given) return given;
        // JSON has no undefined.
        const ops = JSON.parse(JSON.stringify(body.ops)) as Op[];
        server.stream = applyOps(server.stream, ops).stream;
        return { ok: true, version: ++server.version, changesetId: 'x' };
      },
      {
        debounceMs: 60_000,
        onConflict: ({ since }) =>
          e.dispatch({
            effects: changedElsewhere.of(
              since.flatMap((c) => c.ops).flatMap((op) => ('id' in op ? [op.id] : [])),
            ),
          }),
        onExternalContent: (next) => e.takeIn(next, []),
      },
    );
    e.onops = (ops, next) => session.apply(ops, next);
    return { e, session, server };
  }

  it('is saved like any other change, after a save as before it', async () => {
    const { e, session, server } = served();
    e.applyWhole(adoptR(e.whole, 's1', 'ἢ λαμπρόν αἳ ἐξηνθισμέναι'), 'reading');
    await session.flush();
    e.typeAt('e4', 'X');
    e.undo();
    e.undo();
    e.applyWhole(moveLinesOps(e.whole, ['e1'], 1));
    await session.flush();
    expect(server.stream).toEqual(e.whole);
    e.undo();
    e.redo();
    e.undo();
    await session.flush();
    expect(server.stream).toEqual(e.whole);
    expect(e.whole).toEqual(verses());
  });

  it('leaves another’s work when the save meets it, and takes back the rest', async () => {
    const theirs: Op[] = [{ t: 'set', id: 'e14', fields: { form: 'οὗτος' } }];
    let met = false;
    const { e, session } = served((body) => {
      if (met) return null;
      met = true;
      expect(body.ops.length).toBeGreaterThan(0);
      return {
        ok: false,
        conflict: true,
        current: { version: 1, content: applyOps(verses(), theirs).stream },
        since: [{ ops: theirs } as never],
      };
    });
    e.typeAt('e4', 'X');
    // Ours overlaps theirs here, and is set aside.
    e.typeAt('e14', 'ς');
    e.applyWhole(moveLinesOps(e.whole, ['e1'], 1));
    await session.flush();
    expect(e.text.split('\n')).toEqual([LINES[1], `${LINES[0]}X`, LINES[2], 'οὗτος αὐτὰ γάρ']);
    e.undo();
    expect(e.text.split('\n')[0]).toBe(`${LINES[0]}X`);
    // The step that was set aside has nothing to take back.
    e.undo();
    expect(e.text).toContain('οὗτος');
    e.undo();
    expect(e.text).toBe(LINES.join('\n').replace('ταῦτʼ', 'οὗτος'));
  });
});

describe('claimTypedWords', () => {
  const stream: Stream = {
    items: [
      {
        kind: 'token',
        id: 'a',
        form: 'μῆνιν',
        source: { kind: 'witness', transcriptionId: 'A', tokenIds: ['x'] },
      },
      { kind: 'token', id: 'b', form: 'ἄειδε', source: { kind: 'conjecture', conjectureId: 'c' } },
      { kind: 'token', id: 'c', form: 'θεά', source: { kind: 'editor' } },
      { kind: 'token', id: 'd', form: 'Πηληϊάδεω' },
    ],
  };

  it('makes the editor the source of words whose letters were typed over', () => {
    const ops = claimTypedWords(stream, [
      { t: 'set', id: 'a', fields: { form: 'μῆνιν' } },
      { t: 'set', id: 'b', fields: { form: 'ἄειδεν' } },
      { t: 'set', id: 'c', fields: { form: 'θεὰ' } },
      { t: 'set', id: 'd', fields: { form: 'Πηληιάδεω' } },
      { t: 'set', id: 'b', fields: { form: 'ἄειδε' } },
    ]);
    expect(ops).toEqual([{ t: 'set', id: 'b', fields: { source: { kind: 'editor' } } }]);
  });

  it('leaves marks, word division and adoptions alone', () => {
    expect(
      claimTypedWords(stream, [{ t: 'set', id: 'a', fields: { marks: [{ kind: 'crux' }] } }]),
    ).toEqual([]);
    expect(claimTypedWords(stream, [{ t: 'split', id: 'a', at: 2, newId: 'n' }])).toEqual([]);
    expect(
      claimTypedWords(stream, [
        {
          t: 'set',
          id: 'a',
          fields: { form: 'x', source: { kind: 'witness', transcriptionId: 'B', tokenIds: [] } },
        },
      ]),
    ).toEqual([]);
  });
});
