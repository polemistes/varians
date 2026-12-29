/**
 * The editor state that carries the model.
 *
 * One state field holds the model and the operations the last transaction
 * produced. A transaction that changes the document runs the bridge; one
 * that carries a model edit (a mark, a join, an object with its text) applies
 * operations instead, and the history inverts those edits, so undo and redo
 * cover them like text. `setModel` replaces the model wholesale, for a
 * stream that arrived from outside.
 */

import { Annotation, StateEffect, StateField, type Transaction } from '@codemirror/state';
import { invertedEffects } from '@codemirror/commands';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { newId, type Id, type Op, type Stream } from '@varians/core';
import { buildDecorations, buildRunOn } from './decorations.ts';
import {
  afterCaret,
  editModel,
  reconcileModel,
  withForm,
  type Beyond,
  type Intent,
  type Model,
} from './model.ts';
import { mayApply, type Step } from './steps.ts';

export interface ModelEdit {
  /** Operations on the shown items. */
  ops: Op[];
  /** Operations that undo them. */
  reverse: Op[];
  /** Operations on the item after those shown that go with the edit, where it has any. */
  beyond?: Beyond;
  /** The step this is, where its maker has named it. */
  step?: Step;
}

export const setModel = StateEffect.define<Model>();
export const modelEdit = StateEffect.define<ModelEdit>();
/**
 * Operations on the whole stream, not only the items shown: text moved to
 * another page, or brought back from one. The transaction carries the text
 * change that shows them; the editor applies the operations to its whole
 * stream and rebuilds the model. The history inverts them like model edits.
 */
export const wholeEdit = StateEffect.define<ModelEdit>();
export const editIntent = Annotation.define<Intent>();
/** Items someone else has changed: a step of the undo history that would overwrite their change is passed over. */
export const changedElsewhere = StateEffect.define<readonly Id[]>();

export const elsewhereField = StateField.define<ReadonlySet<Id>>({
  create: () => new Set(),
  update(value, tr) {
    const ids = tr.effects.flatMap((e) => (e.is(changedElsewhere) ? [...e.value] : []));
    return ids.length ? new Set([...value, ...ids]) : value;
  },
});

/** Whether an undo or a redo would overwrite what someone else has changed since. */
export function overwrites(tr: Transaction, stream: Stream, edit: ModelEdit): boolean {
  if (!tr.isUserEvent('undo') && !tr.isUserEvent('redo')) return false;
  const elsewhere = tr.startState.field(elsewhereField, false);
  return elsewhere !== undefined && !mayApply(stream, edit, elsewhere);
}

export interface ModelState {
  model: Model;
  /** The operations on the whole stream this transaction produced. */
  ops: Op[];
  /** For typed text: the edit on the shown items and its reverse, which the history keeps. */
  typed?: ModelEdit;
  /** The edits of the whole stream the editor is still to apply. */
  whole?: ModelEdit[];
}

export const modelField = StateField.define<ModelState>({
  create() {
    throw new Error('the model field needs an initial value: add modelField.init(...)');
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setModel)) return { model: effect.value, ops: [] };
    }
    const wholeEdits = tr.effects.filter((e) => e.is(wholeEdit));
    if (wholeEdits.length) {
      // The model no longer matches the document; the editor rebuilds it from the whole stream at once.
      return {
        model: { ...value.model, misaligned: true },
        ops: [],
        whole: wholeEdits.map((e) => e.value),
      };
    }
    const edits = tr.effects.filter((e) => e.is(modelEdit));
    if (edits.length) {
      const doc = tr.newDoc.toString();
      let model = value.model;
      const ops: Op[] = [];
      let failed = false;
      for (const edit of edits) {
        // Passed over whole, with its text: the editor puts the text back to what the stream has.
        if (overwrites(tr, model.view.stream, edit.value))
          return { model: { ...value.model, misaligned: true }, ops: [] };
        try {
          const result = editModel(model, edit.value.ops, doc, newId, edit.value.beyond?.ops);
          model = result.model;
          ops.push(...result.ops);
        } catch (error) {
          failed = true;
          console.warn('[editor] a model edit could not be applied', error);
        }
      }
      if (failed) model = withForm(model, model.form, doc);
      return { model, ops };
    }
    if (!tr.docChanged) {
      if (!tr.selection) return value;
      const model = afterCaret(value.model, tr.newSelection.main.head);
      return model === value.model ? value : { model, ops: [] };
    }
    try {
      const result = reconcileModel(
        value.model,
        tr.changes,
        tr.newDoc.toString(),
        tr.annotation(editIntent),
      );
      return { model: result.model, ops: result.ops, typed: result.typed };
    } catch (error) {
      console.error('[editor] the change could not be read back into the stream', error);
      return { model: { ...value.model, misaligned: true }, ops: [] };
    }
  },
});

export const decorationField = StateField.define<DecorationSet>({
  create(state) {
    return buildDecorations(
      state.field(modelField).model,
      state.facet(EditorView.perLineTextDirection),
    );
  },
  update(deco, tr) {
    const before = tr.startState.field(modelField).model;
    const after = tr.state.field(modelField).model;
    if (after !== before || tr.reconfigured) {
      return buildDecorations(after, tr.state.facet(EditorView.perLineTextDirection));
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * The line breaks not shown, and the spaces that stand for nothing, as
 * replaced ranges that the caret skips (`buildRunOn`). A field of its own, so
 * that the ranges alone are the editor's atomic ranges.
 */
export const runOnField = StateField.define<DecorationSet>({
  create(state) {
    return buildRunOn(state.field(modelField).model);
  },
  update(deco, tr) {
    const before = tr.startState.field(modelField).model;
    const after = tr.state.field(modelField).model;
    if (after !== before) return buildRunOn(after);
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (field) => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

/**
 * Model edits are undone by their reverse operations; so is typed text,
 * whose undo then brings back the very items it removed, ids and all.
 */
export const modelHistory = invertedEffects.of((tr) => {
  const wholes = tr.effects.filter((e) => e.is(wholeEdit));
  if (wholes.length) return wholes.reverse().map((e) => wholeEdit.of(undone(e.value)));
  const edits = tr.effects.filter((e) => e.is(modelEdit));
  if (edits.length) return edits.reverse().map((e) => modelEdit.of(undone(e.value)));
  const typed = tr.docChanged ? tr.state.field(modelField, false)?.typed : undefined;
  return typed ? [modelEdit.of(undone(typed))] : [];
});

/** The edit that undoes an edit. */
function undone({ ops, reverse, beyond, step }: ModelEdit): ModelEdit {
  return {
    ops: reverse,
    reverse: ops,
    ...(step ? { step: { ...step, undone: !step.undone } } : {}),
    ...(beyond ? { beyond: { ops: beyond.reverse, reverse: beyond.ops } } : {}),
  };
}

export const modelExtensions = [decorationField, runOnField, elsewhereField, modelHistory];
