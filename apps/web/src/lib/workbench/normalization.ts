/**
 * Written and read forms in the workbench: the read forms the user typed
 * (for the memory), confirming unchecked words, and what switching the
 * written form on or off does to the text. Every word is read by the rules
 * of its own language (`tokenProfile`). Pure; removals in operations are
 * null, which survives JSON.
 */

import {
  agreeUnderFold,
  coversWord,
  isToken,
  profileOf,
  readingsOfParts,
  tokenProfile,
  words,
  type ProfileFor,
  type Id,
  type Mark,
  type NormalizationMemory,
  type Op,
  type Stream,
  type Token,
} from '@varians/core';
import { isCorrection } from '$lib/editor/marks';
import { endingStops } from '$lib/editor/unicode';

export interface FormPair {
  form: string;
  norm: string;
  /** Whether the written form is an abbreviation of the read form, where that is said. */
  abbreviation?: boolean;
}

/** A read form typed for a token: the pair to remember once the user has left the word. */
export interface TypedReadForm extends FormPair {
  tokenId: Id;
}

/**
 * The read forms set by operations, read from the stream after them: one
 * entry per token. A token whose read form was cleared reads as it is
 * written, and its pair says so.
 */
export function typedReadForms(ops: Op[], after: Stream): { tokenId: Id; pair: FormPair }[] {
  const touched = new Set<Id>();
  for (const op of ops) if (op.t === 'set' && 'norm' in op.fields) touched.add(op.id);
  if (touched.size === 0) return [];
  const out: { tokenId: Id; pair: FormPair }[] = [];
  for (const item of after.items)
    if (isToken(item) && touched.has(item.id))
      out.push({ tokenId: item.id, pair: { form: item.form, norm: item.norm || item.form } });
  return out;
}

/**
 * Whether a pair is one to remember. That a word reads as it is written is
 * only where something else is remembered for it, which was a slip.
 */
export function worthRemembering({ form, norm }: FormPair, memory: NormalizationMemory): boolean {
  return norm !== form || (memory.propose(form) ?? form) !== form;
}

/** Pairs without repeats, in order of first appearance. */
export function distinctPairs(pairs: FormPair[]): FormPair[] {
  const seen = new Set<string>();
  const out: FormPair[] = [];
  for (const pair of pairs) {
    const key = `${pair.form}\u0000${pair.norm}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(pair);
  }
  return out;
}

/** The unchecked tokens among `tokenIds` (all of the stream when omitted). */
export function uncheckedIn(stream: Stream, tokenIds?: Iterable<Id>): Token[] {
  const wanted = tokenIds ? new Set(tokenIds) : null;
  return stream.items.filter(
    (item): item is Token =>
      isToken(item) && item.unchecked === true && (!wanted || wanted.has(item.id)),
  );
}

/**
 * Confirming the read forms of some tokens as they stand: the operations
 * that clear their check marks and the pairs the memory learns.
 */
export function confirmTokens(
  stream: Stream,
  tokenIds: Iterable<Id>,
  memory?: NormalizationMemory,
): { ops: Op[]; pairs: FormPair[] } {
  const ops: Op[] = [];
  const pairs: FormPair[] = [];
  for (const token of uncheckedIn(stream, tokenIds)) {
    ops.push({ t: 'set', id: token.id, fields: { unchecked: null } });
    if (token.norm !== undefined && token.norm !== token.form) {
      pairs.push({ form: token.form, norm: token.norm });
      memory?.remember(token.form, token.norm);
    }
  }
  return { ops, pairs: distinctPairs(pairs) };
}

/**
 * Tokens among `tokenIds` whose check mark the application clears by
 * itself: their written and read forms agree under the fold (`ΜΗΝΙΝ` read
 * as μῆνιν), so there is nothing for the editor to decide.
 */
export function autoConfirmOps(
  stream: Stream,
  tokenIds: Iterable<Id>,
  profiles: ProfileFor = tokenProfile,
): Op[] {
  return uncheckedIn(stream, tokenIds)
    .filter((token) =>
      agreeUnderFold(token.form, token.norm ?? token.form, profileOf(profiles, token)),
    )
    .map((token) => ({ t: 'set' as const, id: token.id, fields: { unchecked: null } }));
}

/**
 * Operations of a command on a text that keeps both forms, so that a change
 * of the one leaves the other what it was: where a written form is changed
 * and nothing said of how the word reads, it reads as it did; and where a
 * part of a divided word is given a read form, the other parts have theirs
 * said as well, or it would be taken for the whole word's.
 */
export function keepReadForms(stream: Stream, ops: readonly Op[]): Op[] {
  const said = new Map<Id, Record<string, unknown>>();
  for (const op of ops)
    if (op.t === 'set' && ('form' in op.fields || 'norm' in op.fields))
      said.set(op.id, { ...said.get(op.id), ...op.fields });
  if (said.size === 0) return [...ops];
  const kept: Op[] = [];
  for (const { tokens } of words(stream)) {
    if (!tokens.some((token) => said.has(token.id))) continue;
    const divided = tokens.length > 1;
    const readings = readingsOfParts(tokens);
    tokens.forEach((token, k) => {
      const fields = said.get(token.id) ?? {};
      const form = typeof fields.form === 'string' ? fields.form : token.form;
      const told = 'norm' in fields;
      if (!readings || (told && !divided)) return;
      const reading = told ? ((fields.norm as string | null) ?? form) : readings[k]!;
      const has = told ? ((fields.norm as string | null) ?? undefined) : token.norm;
      const wanted = divided || reading !== form ? reading : undefined;
      if (wanted === has) return;
      const checked = wanted === undefined ? { unchecked: null } : {};
      kept.push({ t: 'set', id: token.id, fields: { norm: wanted ?? null, ...checked } });
    });
  }
  return [...ops, ...kept];
}

/**
 * Turning the written form on: the text as it stands is the read form, and
 * the written form begins as a copy of it. Every token without a read form
 * of its own gets one, so that correcting the written form to what the
 * witness has leaves the read form where it was.
 */
export function keepWrittenFormOps(stream: Stream): Op[] {
  return words(stream).flatMap(({ tokens }) => {
    // A divided word with one read form for the whole, which does not divide as it does, keeps that.
    const readings = readingsOfParts(tokens) ?? [];
    return tokens.flatMap((token, k): Op[] =>
      readings[k] === undefined || token.norm === readings[k]
        ? []
        : [{ t: 'set', id: token.id, fields: { norm: readings[k] } }],
    );
  });
}

/**
 * Turning the written form off: the read form becomes the only form. Each
 * token with a read form of its own takes it as its form; marks placed on
 * letters of the old written form cover the whole word instead. A correction
 * of some letters goes with them: the read form is the word as corrected, and
 * the word itself was neither struck out nor added.
 */
export function dropWrittenFormOps(stream: Stream): Op[] {
  const ops: Op[] = [];
  const reading = new Map<Id, string>();
  for (const { tokens } of words(stream))
    readingsOfParts(tokens)?.forEach((text, k) => reading.set(tokens[k]!.id, text));
  for (const item of stream.items) {
    if (!isToken(item)) continue;
    const norm = reading.get(item.id) ?? item.norm;
    if (item.norm === undefined && !item.unchecked && (norm ?? item.form) === item.form) continue;
    const fields: Record<string, unknown> = { norm: null, unchecked: null };
    if (norm !== undefined && norm !== item.form) {
      fields.form = norm;
      const marks = wholeMarks(item);
      if (marks !== item.marks) fields.marks = marks ?? null;
    }
    ops.push({ t: 'set', id: item.id, fields });
  }
  return ops;
}

function wholeMarks({ form, marks }: Token): Mark[] | undefined {
  if (!marks || !marks.some((m) => m.from !== undefined || m.to !== undefined)) return marks;
  const out: Mark[] = [];
  const seen = new Set<string>();
  for (const mark of marks) {
    if (isCorrection(mark) && !coversWord(mark, form)) continue;
    const whole: Mark = { kind: mark.kind };
    if (mark.attrs) whole.attrs = mark.attrs;
    const key = JSON.stringify(whole);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(whole);
  }
  return out.length ? out : undefined;
}

/**
 * The words that operations took out of the text, as their written forms have
 * them: a word deleted in the read form is gone from the written one too, where
 * nobody sees it go.
 */
export function wordsGone(before: Stream, ops: Op[], after: Stream): string[] {
  const named = new Set(
    ops.flatMap((op) => (op.t === 'delete' || op.t === 'replace' ? op.ids : [])),
  );
  if (named.size === 0) return [];
  for (const item of after.items) named.delete(item.id);
  return before.items.flatMap((item) => {
    if (!isToken(item) || !named.has(item.id)) return [];
    // Its punctuation stays in the text, with the word before it.
    const letters = item.form.slice(0, item.form.length - endingStops(item.form).length);
    return letters === '' ? [] : [letters];
  });
}
