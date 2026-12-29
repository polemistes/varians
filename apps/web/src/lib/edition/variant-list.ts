/**
 * The list of every variant of an edition, beside its text: what each
 * reads, in short, in the order of the text; which of them a search and the
 * choices of the list leave; and what changes in the outlines when many are
 * judged at once. The readings are made from what the band lists (`variantOf`),
 * by the server for the whole text and by the page for a passage it has just
 * been given, so that the two cannot disagree. Pure.
 */
import type { Id } from '@varians/core';
import { foldQuery } from '$lib/reader/search';
import { labelOfSegments, orderOfSiteIndex } from '$lib/reader/sites';
import {
  chipText,
  gather,
  orderVariantOf,
  restText,
  variantOf,
  type Chip,
  type EditionGroup,
  type Lead,
  type Row,
  type Variant,
  type VariantContext,
  type WitnessChip,
} from '$lib/reader/variant';
import type { ReaderSegment } from '$lib/reader/types';
import { reader as r } from '$lib/strings/reader';
import { nameOfVariant, type JudgedVariant } from './judgements.ts';
import { isReviewedIn, isToReview, type SegmentOutline, type SiteOutline } from './outline.ts';
import { sitesInOrder, type SiteRef } from './workspace.ts';

/** A reading of a variant as the list gives it; the edition's is the first. */
export interface ShortReading {
  words: string;
  /** Said before the words, or in their place. */
  lead?: Lead;
  /** The sigla it has, in the order of the conspectus. */
  sigla: string[];
  /** The sigla of witnesses only reported to have it: what is said of the report is in `besides`. */
  reported?: string[];
  /** What it rests on besides the witnesses, in words. */
  besides?: string;
}

// Making the readings

function witnessesOf(chips: readonly Chip[]): WitnessChip[] {
  return chips.flatMap((chip) => (chip.kind === 'group' ? chip.members : [chip]));
}

function shortReading(row: Row): ShortReading {
  const chips = witnessesOf(row.chips);
  const reported = chips.filter((chip) => chip.reported);
  const besides = [
    ...reported.map((chip) => `${chip.siglum} ${r.variant.reported(chip.reported!.source)}`),
    ...row.rests.map((rest) => restText(row, rest)),
  ];
  return {
    words: row.words,
    ...(row.lead ? { lead: row.lead } : {}),
    sigla: chips.filter((chip) => !chip.reported).map((chip) => chip.siglum),
    ...(reported.length ? { reported: reported.map((chip) => chip.siglum) } : {}),
    ...(besides.length ? { besides: besides.join('; ') } : {}),
  };
}

function withVariant(site: SiteOutline, variant: Variant | null): SiteOutline {
  if (!variant) return site;
  return {
    ...site,
    readings: variant.rows.map(shortReading),
    ...(variant.interpretative ? { interpretative: true as const } : {}),
  };
}

/** The outline of a passage with what each of its variants reads. */
export function withReadings(
  outline: SegmentOutline,
  segment: ReaderSegment,
  context: VariantContext,
): SegmentOutline {
  return {
    ...outline,
    sites: outline.sites.map((site) => withVariant(site, variantOf(segment, site.index, context))),
  };
}

/** The outlines of the variants of the order of segments, with the segments in each order. */
export function ordersWithReadings(
  outlines: readonly SegmentOutline[],
  context: VariantContext,
): SegmentOutline[] {
  return outlines.map((outline) => ({
    ...outline,
    sites: outline.sites.map((site) =>
      withVariant(site, orderVariantOf(orderOfSiteIndex(site.index) ?? -1, context)),
    ),
  }));
}

// The list

export interface VariantEntry {
  /** What the variant is known by, however the passages are drawn: no two entries have the same. */
  id: string;
  ref: SiteRef;
  /** The label of the segments its words lie in. */
  label: string;
  readings: readonly ShortReading[];
  reviewed: boolean;
  toReview: boolean;
}

/** What a judgement on a place is kept under. */
export function judgedVariant(outline: SegmentOutline, site: SiteOutline): JudgedVariant {
  return { segmentId: site.segments[0] ?? outline.segmentId, siteKey: site.key };
}

/** Every variant whose readings are there, the minor ones and those of the order of segments among them, in the order of the text. */
export function variantEntries(
  order: Id[],
  outlines: Record<Id, SegmentOutline>,
  orders: readonly SegmentOutline[],
  reviewed: ReadonlyMap<Id, ReadonlySet<string>>,
  labelOf: Readonly<Record<Id, string>>,
): VariantEntry[] {
  const taken = new Set<string>();
  return sitesInOrder(order, outlines, { minor: true, orders }).flatMap((ref) => {
    const { site, outline } = ref;
    if (!site.readings) return [];
    let id = nameOfVariant(judgedVariant(outline, site));
    if (taken.has(id)) id = `${id} ${site.index}`;
    taken.add(id);
    // A variant of the order stands with the first segment it concerns, which is all its label says: its readings name the others.
    const segments = orderOfSiteIndex(site.index) === null ? site.segments : [ref.segmentId];
    return {
      id,
      ref,
      label: labelOfSegments(segments, labelOf),
      readings: site.readings,
      reviewed: isReviewedIn(outline, site.key, reviewed),
      toReview: isToReview(outline, site, reviewed),
    };
  });
}

/** Which variants the list shows: those left to review, all of them, or the minor ones. */
export type Shown = 'toReview' | 'all' | 'minor';

export interface VariantFilter {
  search: string;
  show: Shown;
  /** Either kind where empty. */
  kind: '' | 'textual' | 'interpretative';
  /** A siglum: the variants at which it has another reading than the edition. Any where empty. */
  witness: string;
}

export const EVERY_VARIANT_TO_REVIEW: VariantFilter = {
  search: '',
  show: 'toReview',
  kind: '',
  witness: '',
};

/** The letters of each reading, folded as a search folds them: made once for the readings of a variant. */
const lettersOf = new WeakMap<readonly ShortReading[], string[]>();
function letters(readings: readonly ShortReading[]): string[] {
  let known = lettersOf.get(readings);
  if (!known) lettersOf.set(readings, (known = readings.map((x) => foldQuery(x.words))));
  return known;
}

/** The entries a filter leaves. What is searched for is found in any reading, whatever its accents, capitals and punctuation; punctuation alone is found in none. */
export function filterVariants(
  entries: readonly VariantEntry[],
  { search, show, kind, witness }: VariantFilter,
): VariantEntry[] {
  const needle = foldQuery(search);
  const nothing = needle === '' && search.trim() !== '';
  if (nothing) return [];
  return entries.filter((entry) => {
    const { site } = entry.ref;
    if (show === 'toReview' ? !entry.toReview : show === 'minor' && !site.minor) return false;
    // The order of segments has no kind.
    if (kind && (site.index < 0 || (kind === 'interpretative') !== !!site.interpretative))
      return false;
    if (witness && !departs(entry.readings, witness)) return false;
    return !needle || letters(entry.readings).some((x) => x.includes(needle));
  });
}

/** Whether a witness has another reading than the edition's. */
function departs(readings: readonly ShortReading[], siglum: string): boolean {
  return readings
    .slice(1)
    .some((x) => x.sigla.includes(siglum) || x.reported?.includes(siglum) === true);
}

/** The sigla of a reading as the list writes them, a group's siglum before its members where all of them have it. */
export function siglaText(
  reading: Pick<ShortReading, 'sigla'>,
  groups: readonly EditionGroup[] = [],
): string {
  const chips = reading.sigla.map((siglum) => ({
    kind: 'witness' as const,
    siglum,
    name: siglum,
    witness: siglum,
    state: false,
  }));
  return gather(chips, groups).map(chipText).join(' ');
}

// Judging many

/** The outlines with some variants minor and others not, by their names: what is not named stays as it is. */
export function withGrades(
  outlines: Record<Id, SegmentOutline>,
  minor: ReadonlyMap<string, boolean>,
): Record<Id, SegmentOutline> {
  const out = { ...outlines };
  for (const [id, outline] of Object.entries(outlines)) {
    let changed = false;
    const sites = outline.sites.map((site) => {
      const now = minor.get(nameOfVariant(judgedVariant(outline, site)));
      if (now === undefined || now === (site.minor === true)) return site;
      changed = true;
      const { minor: _was, ...rest } = site;
      return now ? { ...rest, minor: true as const } : rest;
    });
    if (changed) out[id] = { ...outline, sites };
  }
  return out;
}
