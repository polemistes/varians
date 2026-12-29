/**
 * Variant sites as the reader uses them: which words of the text stand at
 * which site, which sites the reader is shown under the reader's settings,
 * and which words of a witness a site's reading was read from. The print
 * apparatus's entries for a page (`entriesBySegment`) are kept for the print
 * rendition; nothing on screen is made from them.
 */
import {
  apparatusEntries,
  printedKind,
  siteTokenIds,
  trimPunctuation,
  type ApparatusConventions,
  type ApparatusEntry,
  type Attachment,
  type Collation,
  type Site,
  type Unit,
} from '@varians/core';
import { standsIn, unprintedAt, type PassageLike } from './passages';
import type { ReaderNote } from './types';

/**
 * The order of sigla in the apparatus: the conspectus, each witness followed
 * by its further states and the variants it notes, where collated.
 */
export function siglaOrderOf(
  sigla: { siglum: string; states?: { siglum: string }[] | null; variantSiglum?: string | null }[],
): string[] {
  return sigla.flatMap((s) =>
    [s.siglum, ...(s.states ?? []).map((x) => x.siglum), s.variantSiglum].filter(
      (x): x is string => !!x,
    ),
  );
}

/**
 * The label of the segments a variant's words lie in, in the order of the
 * text: one segment's own label, or for several the first and the last
 * ("1.5–1.6").
 */
export function labelOfSegments(
  ids: readonly string[],
  labelOf: Readonly<Record<string, string>>,
): string {
  const first = ids[0];
  if (first === undefined) return '';
  const last = ids[ids.length - 1]!;
  const label = (id: string) => labelOf[id] ?? id;
  return ids.length === 1 ? label(first) : `${label(first)}–${label(last)}`;
}

/** A site of a passage, as the words of the text point at it: by the passage's first segment and the site's index. */
export interface SiteRef {
  segmentId: string;
  siteIndex: number;
}

/** The parts of a passage's view this module reads. */
export interface SegmentSites {
  /** The passage's first segment. */
  segmentId: string;
  label: string;
  /** The segments of the passage, with their labels; a passage of one segment where not given. */
  segments?: readonly (PassageLike['segments'][number] & { label?: string })[];
  /** The segments of each site's words, by site index; the passage's first where not given. */
  siteSegments?: PassageLike['siteSegments'];
  /** Only the sites are read; a collation without its columns will do. */
  collation: Pick<Collation, 'sites'>;
  baseUnits: Unit[];
  attachments: Record<number, Attachment[]>;
}

/** A passage as `passages.ts` reads it, one of one segment where the view does not say. */
export function asPassage(segment: SegmentSites): PassageLike {
  return {
    segmentId: segment.segmentId,
    segments: segment.segments ?? [
      { segmentId: segment.segmentId, from: 0, to: segment.baseUnits.length, printed: true },
    ],
    siteSegments: segment.siteSegments ?? {},
  };
}

/** The label of a site: of the segments its words lie in ("1.5", "1.5–1.6"). */
export function siteLabel(
  segment: SegmentSites,
  siteIndex: number,
  labelOf: Readonly<Record<string, string>> = {},
): string {
  const ids = segment.siteSegments?.[siteIndex];
  if (!ids?.length) return segment.label;
  // The passage's own labels before those of the work, which are many: only the few asked for are looked up.
  const labels: Record<string, string> = {};
  for (const id of ids) {
    const label = segment.segments?.find((p) => p.segmentId === id)?.label || labelOf[id];
    if (label !== undefined) labels[id] = label;
  }
  return labelOfSegments(ids, labels);
}

/** What belongs to one segment of a passage as a whole: the records no variant took, the notes, and who is without the passage. */
export interface SegmentPart<A, N> {
  passage: string;
  unplaced: A[];
  notes: N[];
  absent: string[];
}

/** Each segment's part of the passages, by segment id: its unplaced records and its notes. */
export function segmentParts(
  segments: Readonly<
    Record<
      string,
      | (SegmentSites & {
          unplaced: (Attachment & { segmentId?: string })[];
          notes: ReaderNote[];
          absent: string[];
        })
      | undefined
    >
  >,
): Record<string, SegmentPart<Attachment & { segmentId?: string }, ReaderNote>> {
  const out: Record<string, SegmentPart<Attachment & { segmentId?: string }, ReaderNote>> = {};
  for (const passage of Object.values(segments)) {
    if (!passage) continue;
    const own = (id: string | undefined, part: string) => (id ?? passage.segmentId) === part;
    for (const { segmentId } of asPassage(passage).segments)
      out[segmentId] = {
        passage: passage.segmentId,
        unplaced: passage.unplaced.filter((a) => own(a.segmentId, segmentId)),
        notes: passage.notes.filter((n) => own(n.segmentId, segmentId)),
        absent: passage.absent,
      };
  }
  return out;
}

/** An entry of the apparatus with the key of its variant. */
export type KeyedEntry = ApparatusEntry & { key: string };

/** What the minor variants of a segment concern: its sites, what is attached to them, how their readings stand to the edition's words. */
interface MinorSegment {
  collation: Pick<Collation, 'sites'>;
  attachments: Record<number, Attachment[]>;
}

/**
 * A segment without its minor variants: their sites and what was attached to
 * them. What a reader's page works with unless the reader asks for them.
 */
export function withoutMinor<T extends MinorSegment>(segment: T): T {
  const left = new Set(segment.collation.sites.filter((s) => s.minor).map((s) => s.index));
  if (left.size === 0) return segment;
  const kept = <V>(record: Record<number, V>): Record<number, V> =>
    Object.fromEntries(Object.entries(record).filter(([index]) => !left.has(Number(index))));
  const out = {
    ...segment,
    collation: {
      ...segment.collation,
      sites: segment.collation.sites.filter((s) => !s.minor),
    },
    attachments: kept(segment.attachments),
  };
  return out;
}

/**
 * The segments as a reader's page works with them: the minor variants out
 * or, when the reader asks for them, in, with their flag kept so that the
 * window can say they are minor.
 */
export function withMinor<T extends MinorSegment>(
  segments: Record<string, T>,
  shown: boolean,
): Record<string, T> {
  if (shown) return segments;
  const out: Record<string, T> = {};
  for (const [id, segment] of Object.entries(segments)) out[id] = withoutMinor(segment);
  return out;
}

/** The key of a site in maps and data attributes: `segmentId:siteIndex`. */
export function siteKey(segmentId: string, siteIndex: number): string {
  return `${segmentId}:${siteIndex}`;
}

export function parseSiteKey(key: string): { segmentId: string; siteIndex: number } | null {
  if (isOrderKey(key) || parseNoteKey(key) !== null) return null;
  const at = key.lastIndexOf(':');
  if (at <= 0) return null;
  const siteIndex = Number(key.slice(at + 1));
  return Number.isInteger(siteIndex) ? { segmentId: key.slice(0, at), siteIndex } : null;
}

/** The key of a variant over the order of whole segments, which stands at no site: `order:k`, k its place among the edition's. */
export function orderKey(index: number): string {
  return `order:${index}`;
}

/**
 * The index such a variant goes by where a place is named by its segment and
 * index (`siteIndex`): below 0, since no collation has it. The segment is the
 * first of those it concerns.
 */
export function orderSiteIndex(index: number): number {
  return -1 - index;
}

/** The place among the edition's order variants of one named so; null for a site of a collation. */
export function orderOfSiteIndex(siteIndex: number): number | null {
  return siteIndex < 0 ? -1 - siteIndex : null;
}

export function parseOrderKey(key: string): number | null {
  const found = /^order:(\d+)$/.exec(key);
  return found ? Number(found[1]) : null;
}

export function isOrderKey(key: string): boolean {
  return parseOrderKey(key) !== null;
}

/** The key of a note of the editor's on words that no variant marks: `note:` and its id. */
export function noteKey(id: string): string {
  return `note:${id}`;
}

export function parseNoteKey(key: string): string | null {
  return key.startsWith('note:') ? key.slice(5) : null;
}

/**
 * Every edition token that stands at a variant site, with the sites it
 * stands at: the words of a variant across a boundary in both segments. A site's words come from `siteTokenIds`; a site with no words
 * of the edition (a witness adds something) marks none: it is marked at the
 * point between two words (`markSites`). The site over whole segments that
 * some witnesses do not have (`wanting`) marks the words that stand in a
 * prose paragraph (`prose`, the ids of those words), as any variant is
 * marked on its words; in a verse paragraph it is marked in the margin
 * (`lineMarks`), and its words there keep only their own variants.
 */
export function siteByToken(
  view: {
    segments: Record<string, SegmentSites> | SegmentSites[];
  },
  prose: ReadonlySet<string> = NO_WORDS,
): Map<string, SiteRef[]> {
  const map = new Map<string, SiteRef[]>();
  const add = (tokenId: string, ref: SiteRef) => {
    const list = map.get(tokenId);
    if (!list) map.set(tokenId, [ref]);
    else if (!list.some((r) => r.segmentId === ref.segmentId && r.siteIndex === ref.siteIndex))
      list.push(ref);
  };
  const list = Array.isArray(view.segments) ? view.segments : Object.values(view.segments);
  for (const segment of list) {
    for (const site of segment.collation.sites) {
      for (const id of siteTokenIds(site, segment.baseUnits)) {
        if (site.wanting && !prose.has(id)) continue;
        add(id, { segmentId: segment.segmentId, siteIndex: site.index });
      }
    }
  }
  return map;
}

const NO_WORDS: ReadonlySet<string> = new Set();

/**
 * The keys of the variants a reader is shown, of the segments as the page
 * works with them (the minor variants are in them only where the reader asked
 * for them): every place where some witness reads otherwise or a conjecture or
 * a reported reading is attached, the interpretative ones (the same letters
 * read otherwise) left out unless `interpretative` says they are shown. These
 * are the places that are marked in the text and listed in the variant window
 * and the Variants panel.
 */
export function shownSites(
  segments: Record<string, SegmentSites>,
  interpretative: boolean,
): Set<string> {
  const shown = new Set<string>();
  for (const segment of Object.values(segments)) {
    for (const site of segment.collation.sites) {
      const attached = segment.attachments[site.index] ?? [];
      if (attached.length === 0 && site.readings.every((reading) => reading.base)) continue;
      if (!interpretative && printedKind(site, attached) === 'interpretative') continue;
      shown.add(siteKey(segment.segmentId, site.index));
    }
  }
  return shown;
}

/**
 * The print apparatus's entries under the given conventions, by the segment each
 * variant stands in (the first its words lie in), each labelled by the
 * segments of its words and keyed by its passage. A segment the edition does
 * not print has the entry of its variant under its own id.
 */
export function entriesBySegment(
  segments: Record<string, SegmentSites>,
  conventions: ApparatusConventions,
  siglaOrder: string[],
): Map<string, KeyedEntry[]> {
  const out = new Map<string, KeyedEntry[]>();
  for (const segment of Object.values(segments)) {
    // apparatusEntries reads the sites only.
    const collation = segment.collation as Collation;
    const passage = asPassage(segment);
    for (const part of passage.segments) if (!out.has(part.segmentId)) out.set(part.segmentId, []);
    for (const entry of apparatusEntries(
      collation,
      segment.label,
      segment.attachments,
      conventions,
      siglaOrder,
    )) {
      const at = standsIn(passage, entry.siteIndex);
      const keyed: KeyedEntry = {
        ...entry,
        label: siteLabel(segment, entry.siteIndex),
        key: siteKey(segment.segmentId, entry.siteIndex),
      };
      const list = out.get(at);
      if (list) list.push(keyed);
      else out.set(at, [keyed]);
    }
  }
  return out;
}

/** Entries by site key, for the popover and the hover links. */
export function entryBySite(entries: Map<string, KeyedEntry[]>): Map<string, KeyedEntry> {
  const out = new Map<string, KeyedEntry>();
  for (const list of entries.values()) for (const entry of list) out.set(entry.key, entry);
  return out;
}

/** The site of a segment by its index. */
export function siteOf(segment: SegmentSites | undefined, siteIndex: number): Site | undefined {
  return segment?.collation.sites.find((site) => site.index === siteIndex);
}

/**
 * The tokens of a witness that a site's reading was read from: the units
 * the collation kept for that text, empty where the witness omits the words
 * or lacks the segment. A site opened for a conjecture on words the witnesses
 * agree about keeps no units of the witnesses; there the witness's words are
 * found through the alignment and the witness's own units, when given.
 */
export function witnessTokensAt(
  site: Site | undefined,
  textId: string | null,
  fallback?: { aligned?: number[]; units?: Unit[] },
): string[] {
  if (!site || !textId) return [];
  const ids: string[] = [];
  const add = (unit: Unit | undefined) => {
    for (const id of unit?.tokenIds ?? []) if (!ids.includes(id)) ids.push(id);
  };
  const reading = site.readings.find((r) => r.textIds.includes(textId));
  for (const unit of reading?.units[textId] ?? []) add(unit);
  const agreesUnrecorded =
    (!reading || reading.base) && ids.length === 0 && site.baseTo > site.baseFrom;
  if (agreesUnrecorded && fallback?.aligned && fallback.units) {
    for (let b = site.baseFrom; b < site.baseTo; b++) {
      const index = fallback.aligned[b] ?? -1;
      if (index >= 0) add(fallback.units[index]);
    }
  }
  return ids;
}

/** For each witness text, the index of its unit standing with each edition unit (-1 where none), from the columns. */
export function alignedUnits(
  collation: Pick<Collation, 'columns' | 'baseId'>,
  baseLength: number,
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const column of collation.columns) {
    const base = column.cells.get(collation.baseId);
    if (!base) continue;
    for (const [textId, cell] of column.cells) {
      if (textId === collation.baseId) continue;
      const row = (out[textId] ??= new Array<number>(baseLength).fill(-1));
      if (base.unitIndex < baseLength) row[base.unitIndex] = cell.unitIndex;
    }
  }
  return out;
}

/** The edition tokens of a site, in order: its own words, or, for a point between two words, the neighbour its notes are found by. */
export function editionTokensAt(segment: SegmentSites | undefined, siteIndex: number): string[] {
  const site = siteOf(segment, siteIndex);
  if (!segment || !site) return [];
  const ids = siteTokenIds(site, segment.baseUnits);
  if (ids.length) return ids;
  const neighbour = segment.baseUnits[site.baseFrom - 1] ?? segment.baseUnits[site.baseFrom];
  return [...(neighbour?.tokenIds ?? [])];
}

/** The mark of a variant at a point between two words, standing beside the word it is placed by. */
export interface PointMark {
  /** The keys of the variants at the point, space-separated, for its data attribute. */
  keys: string;
  /** Whether the mark follows the word it is placed by, or precedes it (at the start of a segment). */
  side: 'after' | 'before';
  /** That word, without its punctuation, for the mark's name. */
  word: string;
}

export interface SiteMarking {
  /** Words whose site prints an entry: underlined, and opening it. */
  marked: Set<string>;
  /** The keys of the printed sites of each such word, space-separated, for its data attribute. */
  keysOf: Map<string, string>;
  /** The first word of each printed site: the one that takes the keyboard's focus. */
  tabStops: Set<string>;
  /** The marks of the printed variants at a point between two words, by the token id of the word each follows. */
  after: Map<string, PointMark>;
  /** The marks that precede the first word of a segment, by the token id of that word. */
  before: Map<string, PointMark>;
}

/**
 * Which words open a variant, of the sites shown. A segment the
 * edition does not print is marked at the point after the word before it
 * where that word stands in a prose paragraph (`prose`, the ids of the words
 * that do); in a verse paragraph it is marked between two lines, in the margin.
 */
export function markSites(
  sitesOfToken: Map<string, SiteRef[]>,
  shown: { has(key: string): boolean; keys(): Iterable<string> },
  segments: Record<string, SegmentSites | undefined>,
  prose: ReadonlySet<string> = NO_WORDS,
): SiteMarking {
  const marked = new Set<string>();
  const keysOf = new Map<string, string>();
  for (const [tokenId, refs] of sitesOfToken) {
    const keys = refs
      .map((ref) => siteKey(ref.segmentId, ref.siteIndex))
      .filter((key) => shown.has(key));
    if (keys.length === 0) continue;
    marked.add(tokenId);
    keysOf.set(tokenId, keys.join(' '));
  }
  const tabStops = new Set<string>();
  const after = new Map<string, PointMark>();
  const before = new Map<string, PointMark>();
  const place = (map: Map<string, PointMark>, tokenId: string, mark: PointMark) => {
    const there = map.get(tokenId);
    map.set(tokenId, there ? { ...there, keys: `${there.keys} ${mark.keys}` } : mark);
  };
  for (const key of shown.keys()) {
    const ref = parseSiteKey(key);
    const segment = ref ? segments[ref.segmentId] : undefined;
    const site = ref ? siteOf(segment, ref.siteIndex) : undefined;
    if (!ref || !segment || !site) continue;
    if (site.baseFrom !== site.baseTo) {
      // The first of its words that is marked takes the keyboard's focus: of a variant over whole segments, the first that stands in prose.
      const first = siteTokenIds(site, segment.baseUnits).find((id) =>
        sitesOfToken
          .get(id)
          ?.some((r) => r.segmentId === ref.segmentId && r.siteIndex === ref.siteIndex),
      );
      if (first) tabStops.add(first);
      continue;
    }
    // A point between two words: its mark follows the word before it, or at the start of a segment precedes the first.
    const previous = segment.baseUnits[site.baseFrom - 1];
    const next = segment.baseUnits[site.baseFrom];
    const last = previous?.tokenIds[previous.tokenIds.length - 1];
    const first = next?.tokenIds[0];
    // A segment the edition does not print stands at the point after the last word of the segment before it.
    if (unprintedAt(asPassage(segment), site.index) && !(last && prose.has(last))) continue;
    if (last)
      place(after, last, { keys: key, side: 'after', word: trimPunctuation(previous!.text) });
    else if (first)
      place(before, first, { keys: key, side: 'before', word: trimPunctuation(next!.text) });
  }
  return { marked, keysOf, tabStops, after, before };
}

/**
 * The marking with the editor's notes on words that no variant marks: such
 * words are marked as those of a variant are, and open the note. A note whose
 * words are all marked stands in the windows of their variants; of one that
 * reaches over words of a variant every word is lit with the others.
 */
export function markNotes(
  marking: SiteMarking,
  notes: readonly { id: string; tokenIds: readonly string[] }[],
): SiteMarking {
  const wanted = notes.filter((note) => note.tokenIds.some((id) => !marking.marked.has(id)));
  if (wanted.length === 0) return marking;
  const marked = new Set(marking.marked);
  const keysOf = new Map(marking.keysOf);
  const tabStops = new Set(marking.tabStops);
  for (const note of wanted) {
    for (const id of note.tokenIds) {
      marked.add(id);
      keysOf.set(id, [keysOf.get(id), noteKey(note.id)].filter(Boolean).join(' '));
    }
    tabStops.add(note.tokenIds.find((id) => !marking.marked.has(id))!);
  }
  return { ...marking, marked, keysOf, tabStops };
}
