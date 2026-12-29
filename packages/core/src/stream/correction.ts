/**
 * A word the witness corrects into another: two runs of words next to each
 * other, one deleted and one added, in either order, tied by the mark
 * `subst` on each of their tokens. Collation reads the one before the
 * correction and the other after it (`excludedInState`); here the two are
 * found together, for whatever says or writes them as one correction.
 */

import { isBreak, isToken, type Item, type Token } from './items.ts';
import { wholeTokenMark } from './words.ts';

export type CorrectionSide = 'del' | 'add';

/** Where a correction stands among the items: its first run is `[from, turn)`, its second `[turn, to)`. */
export interface CorrectionPair {
  from: number;
  /** The first token of the second run. */
  turn: number;
  /** The index after the last token of the second run. */
  to: number;
  /** What the first run is; the second is the other. */
  first: CorrectionSide;
}

/** The side of a correction a token stands on: deleted or added as a whole, and tied. */
export function correctionSide(token: Token): CorrectionSide | null {
  if (!wholeTokenMark(token, 'subst')) return null;
  const [del, add] = [wholeTokenMark(token, 'del'), wholeTokenMark(token, 'add')];
  return del === add ? null : del ? 'del' : 'add';
}

/**
 * The corrections of words in a stretch of items, in order. A run without the
 * other side beside it is none: it is a plain deletion or addition. Neither are
 * two runs that are parts of one word. The whole may be the rest of a word
 * divided at the end of a line, or its beginning, of which that part alone was
 * corrected.
 */
export function correctionPairs(items: readonly Item[]): CorrectionPair[] {
  /** The run of one side that begins with the token at `at`: the index after its last token, and of the token after it. */
  const runFrom = (at: number, side: CorrectionSide): { to: number; next: number } => {
    let to = at;
    let i = at;
    for (; i < items.length; i++) {
      const item = items[i]!;
      if (isBreak(item) && item.type !== 'paragraph') continue;
      if (!isToken(item) || correctionSide(item) !== side) break;
      to = i + 1;
    }
    return { to, next: i };
  };
  const joins = (index: number): boolean => {
    const item = items[index];
    return isToken(item) && item.joinNext === true;
  };
  const out: CorrectionPair[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (!isToken(item)) continue;
    const first = correctionSide(item);
    if (first) {
      const one = runFrom(i, first);
      const next = items[one.next];
      const second = isToken(next) ? correctionSide(next) : null;
      if (second) {
        const { to } = runFrom(one.next, second);
        if (!joins(one.to - 1)) out.push({ from: i, turn: one.next, to, first });
        i = to - 1;
      } else i = one.to - 1;
    }
  }
  return out;
}

/** The tokens of a correction on one of its sides. */
export function sideTokens(
  items: readonly Item[],
  pair: CorrectionPair,
  side: CorrectionSide,
): Token[] {
  const [from, to] = pair.first === side ? [pair.from, pair.turn] : [pair.turn, pair.to];
  return items.slice(from, to).filter(isToken);
}
