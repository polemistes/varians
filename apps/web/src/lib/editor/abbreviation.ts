/**
 * An abbreviation: what is written, which is the word's diplomatic form, and
 * what it stands for, which is its normalized form and the expansion its mark
 * carries. A sign that stands for a whole word is written by no letters: the
 * word is then its form too, and the mark says that it is a symbol. Pure.
 */

import type { Mark, Op, Token } from '@varians/core';
import { codePointLength, endingStops } from './unicode.ts';

export interface Abbreviation {
  /** The letters written; empty where a sign stands for the whole word. */
  written: string;
  standsFor: string;
}

const expansionOf = (token: Token): Mark | undefined =>
  (token.marks ?? []).find((m) => m.kind === 'abbr' && typeof m.attrs?.expan === 'string');

const bare = (word: string): string => word.slice(0, word.length - endingStops(word).length);

/** The word as the window begins with it: its two forms, without the punctuation after it. */
export function abbreviationOf(token: Token): Abbreviation {
  const attrs = expansionOf(token)?.attrs;
  return {
    written: attrs?.symbol === true ? '' : bare(token.form),
    standsFor: attrs ? String(attrs.expan) : bare(token.norm ?? token.form),
  };
}

/** How many letters two forms have in common at their beginning. */
function alike(a: string, b: string): number {
  const [x, y] = [Array.from(a), Array.from(b)];
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

/** The operation that makes the word this abbreviation, its normalized form confirmed. */
export function abbreviationOp(token: Token, { written, standsFor }: Abbreviation): Op {
  const symbol = written === '';
  const letters = symbol ? standsFor : written;
  const stops = endingStops(token.form);
  const form = letters + stops;
  const norm = standsFor + endingStops(token.norm ?? token.form);
  const mark: Mark = {
    kind: 'abbr',
    // What else the mark says of it (that it is doubted, how it is marked) stays.
    attrs: { ...(expansionOf(token)?.attrs ?? {}), expan: standsFor },
  };
  delete mark.attrs!.symbol;
  if (symbol) mark.attrs!.symbol = true;
  if (stops) Object.assign(mark, { from: 0, to: codePointLength(letters) });
  // What is said of single letters stays with those that are still there.
  const same = alike(form, token.form);
  const others = (token.marks ?? []).flatMap((m): Mark[] => {
    if (m.kind === 'abbr') return [];
    if (m.from === undefined || m.to === undefined || m.to <= same) return [m];
    return m.from < same ? [{ ...m, to: same }] : [];
  });
  return {
    t: 'set',
    id: token.id,
    fields: { form, norm: norm === form ? null : norm, unchecked: null, marks: [...others, mark] },
  };
}

/** The operation that takes the mark away: the word keeps its two forms. */
export function noAbbreviationOp(token: Token): Op {
  const marks = (token.marks ?? []).filter((m) => m.kind !== 'abbr');
  return { t: 'set', id: token.id, fields: { marks: marks.length ? marks : null } };
}
