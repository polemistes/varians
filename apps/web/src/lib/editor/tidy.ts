/**
 * What a deleted word leaves behind it: the space on the other side of it, and
 * a comma or a full stop that was written with it. While the caret stands there
 * nothing moves, so that one who deletes a word to type another finds the place
 * as it was. When the caret has left, two spaces are one, a line neither begins
 * nor ends with a space, and punctuation left alone goes to the word before it
 * on its line. It is one step with the deletion in the undo history.
 */

import {
  Annotation,
  ChangeSet,
  StateField,
  type EditorState,
  type Extension,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { applyOps, isToken, type Id, type Op, type Token } from '@varians/core';
import { OBJECT_CHAR, type Form } from './bridge.ts';
import { reconcileModel, type Model } from './model.ts';
import { modelEdit, modelField, setModel, wholeEdit } from './state.ts';
import { endingStops, isStop } from './unicode.ts';

/** Where a word was deleted: from the end of the word before it to the beginning of the one after. */
interface Place {
  from: number;
  to: number;
}

interface Run {
  from: number;
  to: number;
  text: string;
}

/** The words, objects and signs of a line: what stands between its spaces. */
function runsOf(line: { from: number; text: string }): Run[] {
  return [...line.text.matchAll(/￼|[^\s￼]+/gu)].map((m) => ({
    from: line.from + m.index,
    to: line.from + m.index + m[0].length,
    text: m[0],
  }));
}

/** The stretch around a position that holds no word: spaces, and signs that stand alone. */
function placeAt(doc: Text, pos: number): Place {
  const line = doc.lineAt(pos);
  let { from, to } = line;
  for (const run of runsOf(line)) {
    if (isStop(run.text)) continue;
    if (run.to <= pos) from = run.to;
    else if (run.from >= pos) {
      to = run.from;
      break;
    } else return { from: pos, to: pos };
  }
  return { from, to };
}

interface Tidying {
  changes: { from: number; to: number }[];
  /** The signs that go to the word before them: where each stands, and where the word ends. */
  joins: { sign: number; word: number }[];
}

/** What there is to put right in a place, by the text alone. */
function tidying(
  doc: Text,
  place: Place,
  mayJoin: (sign: number, word: number) => boolean,
): Tidying {
  const out: Tidying = { changes: [], joins: [] };
  for (let pos = place.from; pos <= place.to; ) {
    const line = doc.lineAt(pos);
    const runs = runsOf(line);
    for (let i = 0; i <= runs.length; i++) {
      const before = runs[i - 1];
      const after = runs[i];
      const from = Math.max(before?.to ?? line.from, place.from);
      const to = Math.min(after?.from ?? line.to, place.to);
      if (to <= from) continue;
      if (
        before &&
        after &&
        isStop(after.text) &&
        !isStop(before.text) &&
        before.text !== OBJECT_CHAR &&
        mayJoin(after.from, before.to)
      ) {
        out.changes.push({ from, to });
        out.joins.push({ sign: after.from, word: before.to });
      } else if (!before || !after) out.changes.push({ from, to });
      else if (to - from > 1) out.changes.push({ from: from + 1, to });
    }
    pos = line.to + 1;
  }
  return out;
}

function tokenOver(model: Model, pos: number, end: 'from' | 'to'): Token | undefined {
  const span = model.ledger.spans.find((s) => s.kind === 'token' && s[end] === pos);
  const item = span ? model.byId.get(span.id) : undefined;
  return isToken(item) ? item : undefined;
}

/** The form that is not shown gets the punctuation its deleted word had there, as the one shown got the sign. */
function otherForm(form: Form, word: Token, sign: Token, now: Token): Op[] {
  const set = (id: Id, fields: Record<string, unknown>): Op[] => [{ t: 'set', id, fields }];
  if (form === 'written') {
    if (word.norm === undefined) return [];
    const norm = word.norm + endingStops(sign.norm ?? sign.form);
    return set(now.id, {
      norm: norm === now.form ? null : norm,
      unchecked: norm === now.form ? null : (word.unchecked ?? null),
    });
  }
  const written = word.form + endingStops(sign.form);
  if (written === word.form) return [];
  const norm = now.norm ?? now.form;
  return set(now.id, { form: written, norm: norm === written ? null : norm });
}

const tidied = Annotation.define<true>();

/** Where a word was deleted last, until the caret has left the place. */
const placeField = StateField.define<Place | null>({
  create: () => null,
  update(place, tr) {
    if (tr.annotation(tidied) || tr.effects.some((e) => e.is(setModel) || e.is(wholeEdit)))
      return null;
    if (!tr.docChanged) return place;
    if (tr.isUserEvent('undo') || tr.isUserEvent('redo')) return null;
    if (tr.isUserEvent('delete')) {
      const found = placeAt(tr.newDoc, tr.newSelection.main.head);
      return tidying(tr.newDoc, found, () => true).changes.length ? found : null;
    }
    return place && { from: tr.changes.mapPos(place.from, -1), to: tr.changes.mapPos(place.to, 1) };
  },
});

/** The change that puts the place right where a word was deleted, once the caret is out of it; null where there is none. */
export function tidyingOf(state: EditorState, leaving = false): TransactionSpec | null {
  const place = state.field(placeField, false);
  if (!place) return null;
  const { from, to } = state.selection.main;
  if (!leaving && from <= place.to && to >= place.from) return null;
  const { model } = state.field(modelField);
  if (model.misaligned) return null;
  const { changes, joins } = tidying(state.doc, place, (sign, word) => {
    const [a, b] = [tokenOver(model, word, 'to'), tokenOver(model, sign, 'from')];
    // A sign of the text never goes to a word that is no part of it, where it would be left out unseen.
    return a !== undefined && b !== undefined && Boolean(a.unassigned) === Boolean(b.unassigned);
  });
  const spec: TransactionSpec = {
    changes,
    annotations: tidied.of(true),
    // The one kind of change the history always puts with the step before it.
    userEvent: 'input.type.compose',
  };
  if (joins.length === 0) return spec;
  const set = ChangeSet.of(changes, state.doc.length);
  const { typed, model: after } = reconcileModel(model, set, set.apply(state.doc).toString());
  if (!typed) return spec;
  const ops = [...typed.ops];
  for (const join of joins) {
    const word = tokenOver(model, join.word, 'to')!;
    const now = after.byId.get(word.id);
    if (isToken(now))
      ops.push(...otherForm(model.form, word, tokenOver(model, join.sign, 'from')!, now));
  }
  const { reverse } = applyOps(model.view.stream, ops);
  const beyond = typed.beyond ? { beyond: typed.beyond } : {};
  return { ...spec, effects: modelEdit.of({ ops, reverse, ...beyond }) };
}

/** Put the place right where a word was deleted, also while the caret is still in it: another text is about to be shown. */
export function tidyNow(view: EditorView): void {
  const spec = tidyingOf(view.state, true);
  if (spec) view.dispatch(spec);
}

export const tidyPlaces: Extension = [
  placeField,
  EditorView.updateListener.of((update) => {
    if (!update.selectionSet && !update.docChanged) return;
    const spec = tidyingOf(update.view.state);
    if (spec) update.view.dispatch(spec);
  }),
];
