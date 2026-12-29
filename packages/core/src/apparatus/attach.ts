/**
 * Placing conjectures and reported readings at the sites of a segment's
 * collation, by the words they concern.
 */

import { unitFold, type Collation } from '../collate/collate.ts';
import { archetypeLetters, fold as foldText, type FoldOptions } from '../normalize/fold.ts';
import type { Unit } from '../stream/words.ts';
import type { Attachment } from './render.ts';

export interface AttachmentCandidate {
  id: string;
  kind: 'conjecture' | 'reported';
  /** The words the record concerns, as text; empty for an addition with no lemma. */
  lemma: string;
  reading: string;
  name: string;
  conjectureKind?: Attachment['conjectureKind'];
  source?: string;
  adopted?: boolean;
  /** Token ids of the edition's or a witness's words the record was anchored to when registered. */
  anchorTokenIds?: string[];
  /** Token ids of the edition's words that were taken from the record: it prints them. */
  printedTokenIds?: string[];
  /**
   * The base's units of the record's own segment, [from, to), where the
   * collation is of a passage of several segments: its lemma is looked for
   * among these units only, so that the same words in a neighbouring
   * segment are not taken. A site is within it when its units are, or, at a
   * point, when the point lies from `from` to `to`. All the units where not
   * given.
   */
  range?: { from: number; to: number };
}

export interface Attached {
  /** The collation with the sites conjectures opened on agreeing text appended. */
  collation: Collation;
  bySite: Record<number, Attachment[]>;
  /** Candidates no site matched; shown at the segment. */
  unplaced: Attachment[];
}

/**
 * A site over base units no witness disagrees about, opened for a conjecture
 * on those words: its only reading is the base's, with every witness that
 * has the words.
 */
function siteOver(
  collation: Collation,
  baseUnits: Unit[],
  from: number,
  to: number,
  index: number,
): Site {
  const sigla = new Set<string>();
  const textIds: string[] = [];
  const units: Record<string, Unit[]> = {};
  const siglumOf = new Map<string, string>(Object.entries(collation.sigla ?? {}));
  for (const site of collation.sites)
    for (const r of site.readings) r.textIds.forEach((id, k) => siglumOf.set(id, r.sigla[k]!));
  // A text that reads otherwise somewhere within these words does not have them: its own places say what it has.
  const departing = new Set<string>();
  for (const site of collation.sites) {
    const overlaps =
      site.baseTo > site.baseFrom
        ? site.baseFrom < to && from < site.baseTo
        : from < site.baseFrom && site.baseFrom < to;
    if (!overlaps) continue;
    for (const r of site.readings) if (!r.base) for (const id of r.textIds) departing.add(id);
  }
  // Every other text in the columns the base units occupy, but not one that has lost any of them: it is not there.
  const lost = new Set<string>();
  for (const column of collation.columns) {
    const baseCell = column.cells.get(collation.baseId);
    if (!baseCell || baseCell.unitIndex < from || baseCell.unitIndex >= to) continue;
    for (const [textId, cell] of column.cells) {
      if (cell.lacunose) lost.add(textId);
      else if (!textIds.includes(textId) && !departing.has(textId)) textIds.push(textId);
    }
  }
  for (const id of lost) if (textIds.includes(id)) textIds.splice(textIds.indexOf(id), 1);
  if (!textIds.includes(collation.baseId)) textIds.unshift(collation.baseId);
  for (const id of textIds) {
    units[id] = id === collation.baseId ? baseUnits.slice(from, to) : [];
    sigla.add(siglumOf.get(id) ?? id);
  }
  const text = baseUnits
    .slice(from, to)
    .map((u) => u.text)
    .join(' ');
  return {
    index,
    columnFrom: 0,
    columnTo: 0,
    baseFrom: from,
    baseTo: to,
    readings: [
      {
        text,
        fold: '',
        textIds,
        sigla: textIds.map((id) => siglumOf.get(id) ?? (id === collation.baseId ? 'ed.' : id)),
        units,
        omission: false,
        lacunose: false,
        base: true,
      },
    ],
    // Until what is attached says otherwise (see attachToSites).
    kind: 'textual',
  };
}

import type { Site } from '../collate/collate.ts';

function toAttachment(c: AttachmentCandidate): Attachment {
  const out: Attachment = { kind: c.kind, id: c.id, text: c.reading, name: c.name };
  if (c.conjectureKind) out.conjectureKind = c.conjectureKind;
  if (c.source) out.source = c.source;
  if (c.adopted) out.adopted = true;
  return out;
}

/**
 * Match each candidate to a site: where the edition prints it, by its words
 * there, which are its own place whatever wider variant they lie in; else
 * first by its anchor token ids (the site
 * over its lemma there, or over the words the edition has there now, opened
 * where the comparison has none over exactly those), then by lemma against
 * the base reading, then by lemma against any reading, then by the proposed
 * reading against the base (an adopted conjecture whose lemma is no longer
 * printed).
 */
export function attachToSites(
  collation: Collation,
  baseUnits: Unit[],
  candidates: AttachmentCandidate[],
  fold?: FoldOptions,
): Attached {
  const bySite: Record<number, Attachment[]> = {};
  const unplaced: Attachment[] = [];
  const sites: Site[] = [...collation.sites];
  const { key, baseKeys } = keysOf(baseUnits, fold);
  const baseFoldOver = (from: number, to: number) => baseKeys.slice(from, to).join(' ');
  /** The site over some words of the base, opened where there is none. */
  const placeOver = (from: number, to: number): number => {
    const k = sites.findIndex((site) => site.baseFrom === from && site.baseTo === to);
    if (k >= 0) return k;
    sites.push(siteOver(collation, baseUnits, from, to, sites.length));
    return sites.length - 1;
  };
  for (const candidate of candidates) {
    const lemma = key(candidate.lemma);
    const reading = key(candidate.reading);
    let found: number | null = null;
    const range = candidate.range;
    const inRange = (from: number, to: number) => !range || (range.from <= from && to <= range.to);
    // The first site within the candidate's own segment that meets the test.
    const first = (test: (site: Site) => boolean): number | null => {
      const k = sites.findIndex((site) => inRange(site.baseFrom, site.baseTo) && test(site));
      return k < 0 ? null : k;
    };
    const { printedTokenIds = [], anchorTokenIds = [] } = candidate;
    const anchor = [...anchorTokenIds, ...printedTokenIds];
    const anchored = (from: number, to: number): boolean => {
      for (let i = from; i < to; i++)
        if (baseUnits[i]?.tokenIds.some((id) => anchor.includes(id))) return true;
      return false;
    };
    /** The record's reading is printed at its anchor, though the place found may cover more words. */
    let printed = false;
    const own = baseUnits.flatMap((unit, k) =>
      unit.tokenIds.some((id) => printedTokenIds.includes(id)) ? [k] : [],
    );
    // Its words are its place, unless other words have been put between them.
    if (own.length > 0 && own.length === own[own.length - 1]! - own[0]! + 1) {
      printed = true;
      found = placeOver(own[0]!, own[own.length - 1]! + 1);
    } else if (anchor.length) {
      const covering = sites
        .map((site, k) => ({ site, k }))
        .filter(({ site }) => anchored(site.baseFrom, site.baseTo));
      // Where the edition has some words at the anchor.
      const atAnchor = (words: string) =>
        words === ''
          ? undefined
          : lemmaOccursIn(baseUnits, words, fold).find(
              (o) => inRange(o.from, o.to) && anchored(o.from, o.to),
            );
      // The site over the lemma's own words, whether or not the comparison has one: those words may stand
      // within a wider variant, or have a narrower one within them, and to adopt the record there would
      // replace other words than its own.
      const exact = covering.find(
        ({ site }) => lemma !== '' && baseFoldOver(site.baseFrom, site.baseTo) === lemma,
      );
      const there = exact ? undefined : atAnchor(candidate.lemma);
      if (exact) found = exact.k;
      else if (there) found = placeOver(there.from, there.to);
      else {
        // The edition prints other words there than the lemma. The site at the anchor is over them, or over
        // more: then the record stands on the anchor's words alone, unless it is what the edition prints
        // there. Never the site over the whole segment, for the witnesses without it, which has every word.
        const site = covering.find((c) => !c.site.wanting);
        if (site) {
          printed = atAnchor(candidate.reading) !== undefined;
          const at = baseUnits.flatMap((_, i) => (anchored(i, i + 1) ? [i] : []));
          found = printed ? site.k : placeOver(at[0]!, at[at.length - 1]! + 1);
        }
      }
    }
    if (found === null && lemma !== '') {
      found =
        first((site) =>
          site.readings.some(
            (r) =>
              r.base && (r.fold === lemma || baseFoldOver(site.baseFrom, site.baseTo) === lemma),
          ),
        ) ?? first((site) => site.readings.some((r) => r.fold === lemma));
    }
    if (found === null && reading !== '') {
      found = first((site) =>
        site.readings.some(
          (r) =>
            r.base && (r.fold === reading || baseFoldOver(site.baseFrom, site.baseTo) === reading),
        ),
      );
    }
    if (found === null) {
      // Words the witnesses agree on: open a site for the conjecture there, at the occurrence
      // its anchor names where the words stand more than once.
      const occurrences = (
        lemma !== ''
          ? lemmaOccursIn(baseUnits, candidate.lemma, fold)
          : reading !== ''
            ? lemmaOccursIn(baseUnits, candidate.reading, fold)
            : []
      ).filter((o) => inRange(o.from, o.to));
      const where =
        (anchor.length ? occurrences.find((o) => anchored(o.from, o.to)) : undefined) ??
        occurrences[0];
      if (where) found = placeOver(where.from, where.to);
    }
    if (found === null) {
      unplaced.push(toAttachment(candidate));
      continue;
    }
    const site = sites[found]!;
    const attachment = toAttachment(candidate);
    // A candidate whose reading is what the edition prints is the adopted one, whether or not it was recorded as such.
    if (
      !attachment.adopted &&
      reading !== '' &&
      (printed ||
        site.readings.some((r) => r.base && r.fold === reading) ||
        baseFoldOver(site.baseFrom, site.baseTo) === reading)
    ) {
      attachment.adopted = true;
    }
    (bySite[site.index] ??= []).push(attachment);
  }
  // A place only conjectures or reports open is interpretative when they all have the edition's letters.
  for (let i = collation.sites.length; i < sites.length; i++) {
    const site = sites[i]!;
    const letters = archetypeLetters(site.readings[0]!.text);
    const here = bySite[site.index] ?? [];
    if (here.length && here.every((a) => a.text !== '' && archetypeLetters(a.text) === letters))
      sites[i] = { ...site, kind: 'interpretative' };
  }
  return { collation: { ...collation, sites }, bySite, unplaced };
}

/**
 * The comparison keys of a candidate's words and of the base's: by `fold`
 * where one is given; else each word of the base by the fold of its own
 * language, and the candidate's words, which carry none, by the fold of the
 * language most of the base's words have.
 */
function keysOf(
  baseUnits: Unit[],
  fold: FoldOptions | undefined,
): { key: (text: string) => string; baseKeys: string[] } {
  const words = fold ?? unitFold(mainLanguage(baseUnits));
  const key = (text: string) =>
    text
      .split(/\s+/u)
      .filter((w) => w)
      .map((w) => foldText(w, words))
      .join(' ');
  const baseKeys = baseUnits.map((u) => (u.gap ? '' : foldText(u.text, fold ?? unitFold(u.lang))));
  return { key, baseKeys };
}

/** The language most of the units have, the first met where two have as many. */
function mainLanguage(units: readonly Unit[]): string | undefined {
  const counts = new Map<string, number>();
  for (const unit of units)
    if (!unit.gap && unit.lang !== undefined)
      counts.set(unit.lang, (counts.get(unit.lang) ?? 0) + 1);
  let best: string | undefined;
  for (const [lang, n] of counts) if (best === undefined || n > counts.get(best)!) best = lang;
  return best;
}

/** Whether a candidate's words occur in a segment at all (for anchoring a new conjecture). */
export function lemmaOccursIn(
  baseUnits: Unit[],
  lemma: string,
  fold?: FoldOptions,
): { from: number; to: number }[] {
  const { key, baseKeys: keys } = keysOf(baseUnits, fold);
  const words = key(lemma)
    .split(' ')
    .filter((w) => w);
  if (words.length === 0) return [];
  const out: { from: number; to: number }[] = [];
  for (let i = 0; i + words.length <= keys.length; i++) {
    if (words.every((w, k) => keys[i + k] === w)) out.push({ from: i, to: i + words.length });
  }
  return out;
}
