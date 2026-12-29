/**
 * The words of a conjecture that the edition prints, in its collation.
 *
 * No witness has them, so their letters do not say which of a witness's
 * words stand in their place: aligned with them alone, the words a witness
 * has beside them are drawn to them, and the variant that stands there would
 * be one with the conjecture, as though it had been conjectured too. What
 * says it is the conjecture's own record, which names the words it is on,
 * its lemma. So a witness is aligned there with the lemma, unless the
 * conjecture's words fit it better; what it has for the lemma is what it has
 * for the conjecture, whole; and what stands beside the conjecture is read
 * as it was before the edition printed it.
 *
 * Nothing of this depends on another witness: the lemma is the edition's.
 */

import type { Id, Stream } from '../stream/items.ts';
import type { Unit } from '../stream/words.ts';
import type { Aligned, Atom, CollationText } from './collate.ts';

/** A stretch of the base's units, [from, to), that is the words of a conjecture. */
export interface Conjectured {
  from: number;
  to: number;
  /** The words the conjecture is on, none where it adds words; absent where they are not known. */
  lemma?: readonly Unit[];
}

/** The conjecture each word of an edition was taken from, by token id. */
export function conjectureOfTokens(stream: Stream): Map<Id, Id> {
  const out = new Map<Id, Id>();
  for (const item of stream.items)
    if (item.kind === 'token' && item.source?.kind === 'conjecture')
      out.set(item.id, item.source.conjectureId);
  return out;
}

/**
 * The stretches of an edition's units that are the words of a conjecture,
 * with the words each is on. Where the words of one conjecture no longer
 * stand together, none of its stretches is what the lemma was replaced by.
 */
export function conjecturedIn(
  units: readonly Unit[],
  conjectureOf: ReadonlyMap<Id, Id>,
  lemmaOf: ReadonlyMap<Id, string>,
): Conjectured[] {
  if (conjectureOf.size === 0) return [];
  const found: (Conjectured & { id: Id })[] = [];
  units.forEach((unit, k) => {
    const id = unit.tokenIds.length ? conjectureOf.get(unit.tokenIds[0]!) : undefined;
    if (id === undefined || unit.tokenIds.some((token) => conjectureOf.get(token) !== id)) return;
    const last = found[found.length - 1];
    if (last && last.id === id && last.to === k) last.to = k + 1;
    else found.push({ id, from: k, to: k + 1 });
  });
  return found.map(({ id, from, to }) => {
    const lemma = lemmaOf.get(id);
    if (lemma === undefined || found.some((other) => other.id === id && other.from !== from))
      return { from, to };
    const { lang } = units[from]!;
    const words = lemma.split(/\s+/u).filter((word) => word.length > 0);
    return {
      from,
      to,
      lemma: words.map((text) => ({
        text,
        tokenIds: [],
        ...(lang !== undefined ? { lang } : {}),
      })),
    };
  });
}

/** A row of the alignment: a word of the base or of a lemma, or the place where the two ways past a conjecture meet. */
interface Row {
  /** The best score with each number of the witness's words taken. */
  best: number[];
  /**
   * How each was come to: 0, a word against a word; 1, a word of the row
   * alone; 2, one of the witness alone. Where two ways meet, which of them.
   */
  move: Uint8Array;
  before: Row[];
  /** Where two ways meet: which conjecture they pass. */
  passes?: number;
}

/**
 * Which of the conjectures a witness is to be aligned with by the lemma.
 * The alignment has two ways past each, its words and the words it is on,
 * and the better one tells. How many words each has says nothing: what a
 * witness is without counts for neither, nor does what it has lost, so that
 * the conjecture's words are the better way only where the witness has some
 * of them, or words near them. Where neither is better it is the lemma,
 * unless the witness has just the conjecture's words there.
 */
export function readsLemma(
  units: number,
  conjectures: readonly Conjectured[],
  away: ReadonlySet<number>,
  words: number,
  compare: {
    /** What the letters say of a word of the base, or of the k-th conjecture's lemma, against one of the witness. */
    base(b: number, w: number): number;
    lemma(k: number, l: number, w: number): number;
    /** The witness has the base's word. */
    same(b: number, w: number): boolean;
    /** The witness has lost something there. */
    lost(w: number): boolean;
    /** What a word that stands against nothing costs. */
    alone: number;
  },
): boolean[] {
  const { alone } = compare;
  const word = (before: Row, says: (w: number) => number): Row => {
    const best = [before.best[0]! + alone];
    const move = new Uint8Array(words + 1);
    move[0] = 1;
    for (let j = 1; j <= words; j++) {
      best[j] = before.best[j - 1]! + says(j - 1);
      if (before.best[j]! + alone > best[j]!) {
        best[j] = before.best[j]! + alone;
        move[j] = 1;
      }
      if (best[j - 1]! + alone > best[j]!) {
        best[j] = best[j - 1]! + alone;
        move[j] = 2;
      }
    }
    return { best, move, before: [before] };
  };
  let row: Row = {
    best: Array.from({ length: words + 1 }, (_, j) => j * alone),
    move: new Uint8Array(words + 1).fill(2),
    before: [],
  };
  for (let b = 0; b < units; ) {
    const k = conjectures.findIndex((c) => c.from === b);
    const { from, to, lemma } = conjectures[k] ?? { from: b, to: b + 1 };
    let own = row;
    for (; b < to; b++) {
      const at = b;
      if (away.has(at)) continue;
      own = word(own, (w) => (lemma && compare.lost(w) ? 2 * alone : compare.base(at, w)));
    }
    if (!lemma) {
      row = own;
      continue;
    }
    // A word without one of the witness's costs nothing on either way.
    const [ofLemma, ofWords] = [lemma.length * -alone, (to - from) * -alone];
    let other = row;
    lemma.forEach((_, l) => (other = word(other, (w) => compare.lemma(k, l, w))));
    const move = new Uint8Array(words + 1);
    const best = own.best.map((_, j) => {
      const [byWords, byLemma] = [own.best[j]! + ofWords, other.best[j]! + ofLemma];
      const has = () => {
        for (let x = 1; x <= to - from; x++)
          if (j < x || !compare.same(to - x, j - x)) return false;
        return true;
      };
      move[j] = byLemma > byWords || (byLemma === byWords && !has()) ? 1 : 0;
      return Math.max(byLemma, byWords);
    });
    row = { best, move, before: [own, other], passes: k };
  }
  const out = conjectures.map(() => false);
  for (let j = words; row.before.length > 0; ) {
    const way = row.move[j]!;
    if (row.passes !== undefined) {
      out[row.passes] = way === 1;
      row = row.before[way]!;
    } else {
      if (way !== 1) j--;
      if (way !== 2) row = row.before[0]!;
    }
  }
  return out;
}

/** The base with the lemma in place of the words of some conjectures, for aligning a witness with. */
export interface WithLemmas {
  units: Unit[];
  /** For each unit, the base's unit it is, or null for a word of a lemma. */
  unitOf: (number | null)[];
  /** The conjectures replaced: the base's units [from, to) and the units [at, end) that stand for them. */
  stands: { from: number; to: number; at: number; end: number }[];
}

export function withLemmas(
  base: readonly Unit[],
  conjectures: readonly Conjectured[],
  chosen: readonly boolean[],
): WithLemmas {
  const out: WithLemmas = { units: [], unitOf: [], stands: [] };
  for (let b = 0; b < base.length; ) {
    const k = conjectures.findIndex((c, i) => c.from === b && chosen[i]);
    const lemma = conjectures[k]?.lemma;
    if (!lemma) {
      out.units.push(base[b]!);
      out.unitOf.push(b);
      b++;
      continue;
    }
    const at = out.units.length;
    for (const unit of lemma) {
      out.units.push(unit);
      out.unitOf.push(null);
    }
    const { from, to } = conjectures[k]!;
    out.stands.push({ from, to, at, end: out.units.length });
    b = to;
  }
  return out;
}

/**
 * A witness aligned with the base in which lemmas stand for conjectures, as
 * aligned with the base itself: at each of those it departs over all the
 * conjecture's words, with what it has for the lemma, and with what it reads
 * across an end of it; and where it has lost any of the lemma, it is not
 * there. What it has beside them stands where it stood.
 */
export function overConjectures(read: Aligned, base: number, lemmas: WithLemmas): Aligned {
  const { stands, unitOf } = lemmas;
  type Stand = (typeof stands)[number];
  const isGap = (w: number) => read.text.units[w]!.gap !== undefined;
  const standAt = (unit: number) => stands.find((s) => s.at <= unit && unit < s.end)!;
  /** The conjecture whose place a point between two units is in. */
  const standOver = (slot: number): Stand | undefined =>
    stands.find((s) => (s.at === s.end ? slot === s.at : s.at < slot && slot < s.end));
  const slotOf = (slot: number): number =>
    slot === 0 ? 0 : (unitOf[slot - 1] ?? standAt(slot - 1).to - 1) + 1;
  const startOf = (unit: number): number => unitOf[unit] ?? standAt(unit).from;

  /** The conjectures whose lemma a departure is over, or part of it. */
  const touched = (atom: Atom): Stand[] => {
    if (atom.from === atom.to) {
      const over = standOver(atom.from);
      return over ? [over] : [];
    }
    return stands.filter((s) =>
      s.at === s.end
        ? atom.from < s.at && s.at < atom.to
        : Math.max(atom.from, s.at) < Math.min(atom.to, s.end),
    );
  };
  /** The departure each of the witness's words stands in. */
  const departureOf = new Map(
    read.atoms.flatMap((atom) => atom.units.map((w) => [w, atom] as const)),
  );
  /** The departure a word at a point stands in, where that is beside the lemma there and the word no part of what it has for it. */
  const besideOf = (w: number, over: Stand): Atom | undefined => {
    const departure = departureOf.get(w);
    return departure && !touched(departure).includes(over) ? departure : undefined;
  };

  // The witness's words, each with the base's unit it stands with; those for a lemma from its last word back.
  const pairOf = new Array<number>(base).fill(-1);
  const inserted: number[][] = Array.from({ length: base + 1 }, () => []);
  const lost = new Set<number>();
  const own = new Map<Stand, number[]>(stands.map((s) => [s, []]));
  const gone = new Set<Stand>();
  for (let slot = 0; slot <= unitOf.length; slot++) {
    const over = standOver(slot);
    for (const w of read.inserted[slot]!) {
      const departure = over && besideOf(w, over);
      // Where a conjecture adds words, what stood at the point stands on the side of it that it was read with.
      if (over && departure && departure.from >= slot) inserted[over.to]!.push(w);
      else if (!over || departure) inserted[slotOf(slot)]!.push(w);
      else if (isGap(w)) gone.add(over);
      else own.get(over)!.push(w);
    }
    if (slot === unitOf.length) break;
    const b = unitOf[slot]!;
    const w = read.pairOf[slot]!;
    if (b !== null) {
      pairOf[b] = w;
      if (read.lost.has(slot)) lost.add(b);
      continue;
    }
    const stand = standAt(slot);
    if (read.lost.has(slot) || (w >= 0 && isGap(w))) gone.add(stand);
    if (w >= 0 && !isGap(w)) own.get(stand)!.push(w);
  }
  for (const stand of stands) {
    const { from, to, at, end } = stand;
    // Words added at a point are not there either where the word on a side of it is lost.
    if (at === end && (read.lost.has(at - 1) || read.lost.has(at))) gone.add(stand);
    if (gone.has(stand)) {
      for (let b = from; b < to; b++) lost.add(b);
      continue;
    }
    const words = own.get(stand)!;
    const pairs = Math.min(words.length, to - from);
    inserted[from]!.push(...words.slice(0, words.length - pairs));
    for (let x = 1; x <= pairs; x++) pairOf[to - x] = words[words.length - x]!;
  }

  // Its departures: those that touch no lemma as they were, the others one with the conjecture's.
  const same = new Map<Atom, Atom>();
  const atoms: Atom[] = [];
  let groups = stands.map((stand) => ({ stands: [stand], atoms: [] as Atom[] }));
  for (const atom of read.atoms) {
    const over = touched(atom);
    if (over.length === 0) {
      const from = atom.from === atom.to ? slotOf(atom.from) : startOf(atom.from);
      const to = atom.from === atom.to ? from : slotOf(atom.to);
      const moved = { ...atom, from, to };
      same.set(atom, moved);
      atoms.push(moved);
      continue;
    }
    const one = groups.filter((group) => group.stands.some((s) => over.includes(s)));
    groups = groups.filter((group) => !one.includes(group));
    groups.push({
      stands: one.flatMap((group) => group.stands),
      atoms: [...one.flatMap((group) => group.atoms), atom],
    });
  }
  const push = (
    from: number,
    to: number,
    words: Iterable<number>,
    lacunose: boolean,
    transposed = false,
  ) => {
    const units = lacunose ? [] : [...new Set(words)].filter((w) => !isGap(w));
    units.sort((x, y) => x - y);
    atoms.push({ from, to, units, lacunose, transposed, steps: [] });
  };
  for (const group of groups) {
    const reaches = group.atoms.filter((atom) => atom.to > atom.from);
    const from = Math.min(
      ...group.stands.map((s) => s.from),
      ...reaches.map((a) => startOf(a.from)),
    );
    const to = Math.max(...group.stands.map((s) => s.to), ...reaches.map((a) => slotOf(a.to)));
    if (!group.stands.some((s) => gone.has(s))) {
      const words = [
        ...group.stands.flatMap((s) => own.get(s)!),
        ...group.atoms.flatMap((a) => a.units),
      ];
      // The words of a lemma in another order are that still, and joined to nothing beside them.
      push(
        from,
        to,
        words,
        false,
        group.atoms.some((atom) => atom.transposed),
      );
      continue;
    }
    // Something is lost here: each conjecture stands by itself, and what the witness reads beside one.
    for (const s of group.stands) push(s.from, s.to, own.get(s)!, gone.has(s));
    const free = (b: number) => !group.stands.some((s) => s.from <= b && b < s.to);
    for (const atom of reaches) {
      const last = slotOf(atom.to);
      for (let b = startOf(atom.from); b < last; b++) {
        if (!free(b)) continue;
        let end = b;
        while (end < last && free(end)) end++;
        push(b, end, atom.units, atom.lacunose);
        b = end;
        // The words it has there are said once.
        if (!atom.lacunose) break;
      }
    }
  }
  atoms.sort((x, y) => x.from - y.from || x.to - y.to);
  const far = read.far.flatMap(([x, y]): [Atom, Atom][] => {
    const [one, other] = [same.get(x), same.get(y)];
    return one && other ? [[one, other]] : [];
  });
  return { ...read, atoms, pairOf, inserted, lost, far };
}

/** The conjecture whose words a place lies within, by its position; -1 where it lies within none. */
export function conjectureAround(
  conjectures: readonly Conjectured[],
  from: number,
  to: number,
): number {
  return conjectures.findIndex((c) =>
    from === to ? c.from < from && to < c.to : c.from <= from && to <= c.to,
  );
}

/** Whether a conjecture's lemma is what it reads: then it says nothing that its words do not. */
export function readsAsItsLemma(own: readonly string[], lemma: readonly string[]): boolean {
  return own.length === lemma.length && own.every((key, k) => key === lemma[k]);
}

/** The conjectures of a segment's text in a passage, after the units of the segments before it. */
export function conjecturesInPassage(
  text: CollationText,
  before: number,
  segmentId: Id,
): Conjectured[] {
  return (text.conjectured ?? []).map(({ from, to, lemma }) => ({
    from: from + before,
    to: to + before,
    ...(lemma ? { lemma: lemma.map((unit) => ({ ...unit, segmentId })) } : {}),
  }));
}
