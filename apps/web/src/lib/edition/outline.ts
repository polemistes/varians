/**
 * The outline of an edition's passages: of each, only what the editor needs
 * of every passage of the text at once, which is where the places of
 * variation stand (to mark their words, to count them and to step from one
 * to the next) and which words have drifted from their source. The
 * collation of a passage is much larger and is asked for only where the
 * editor looks. Pure, so that the server makes outlines and the page makes
 * them again from a passage it has just been given.
 */
import { orderVariantKey, siteKey, siteTokenIds, type Id, type OrderVariant } from '@varians/core';
import { orderSiteIndex } from '$lib/reader/sites';
import { standsIn, unprintedAt, type PassageLike } from '$lib/reader/passages';
import { isOpen, type SegmentForAdoption } from './adopt-client.ts';
import type { ShortReading } from './variant-list.ts';
import { siteDeparts } from './workspace.ts';

/** A place of variation: one that shows in the text, or one the editor judges minor, which does not. */
export interface SiteOutline {
  index: number;
  baseFrom: number;
  baseTo: number;
  /** The edition's words the place covers; none for an insertion point. */
  tokens: Id[];
  /** The key the review marks of the place are kept under. */
  key: string;
  /** The segments its words lie in, in the order of the passage: the first is where it stands. */
  segments: Id[];
  /** A segment the edition does not print: the place is that segment, standing after the edition's segment `after`. */
  unprinted?: { segmentId: Id; after: Id };
  /** Something at it waits for the editor's word, as far as its readings and attachments say: neither the review marks nor the grade are considered. */
  needs: boolean;
  /** The editor judges it minor: its words are not marked, it is not counted, and steps pass over it. */
  minor?: true;
  /** What it reads, for the list of all variants: there once that has been asked for (`withReadings`). */
  readings?: ShortReading[];
  /** With the readings: the letters are the same, read otherwise. */
  interpretative?: true;
}

export interface SegmentOutline {
  /** The passage's first segment. */
  segmentId: Id;
  /** The segments of the passage, in order. */
  segments: { segmentId: Id; printed: boolean }[];
  /** The places, in the order their words stand in the passage, the minor ones among them. */
  sites: SiteOutline[];
  /** The edition's words taken from a witness that now reads otherwise there. */
  drift: Id[];
}

/** The parts of a passage's view an outline is made from. */
export type SegmentForOutline = SegmentForAdoption &
  PassageLike & {
    drift?: { tokenId: Id }[];
  };

/** The outline of a passage. */
export function outlineOf(segment: SegmentForOutline): SegmentOutline {
  const sites = segment.collation.sites
    .filter((site) => siteDeparts(segment, site))
    .sort((a, b) => a.baseFrom - b.baseFrom || a.baseTo - b.baseTo)
    .map((site): SiteOutline => {
      const unprinted = unprintedAt(segment, site.index);
      return {
        index: site.index,
        baseFrom: site.baseFrom,
        baseTo: site.baseTo,
        tokens: siteTokenIds(site, segment.baseUnits),
        key: siteKey(site, segment.baseUnits),
        segments: [...(segment.siteSegments[site.index] ?? [standsIn(segment, site.index)])],
        ...(unprinted ? { unprinted } : {}),
        needs: isOpen(segment, site),
        ...(site.minor ? { minor: true as const } : {}),
      };
    });
  return {
    segmentId: segment.segmentId,
    segments: segment.segments.map((p) => ({ segmentId: p.segmentId, printed: p.printed })),
    sites,
    drift: (segment.drift ?? []).map((d) => d.tokenId),
  };
}

/**
 * The outlines of the variants of the order of segments: each of one place,
 * which stands in the first of the segments it concerns and has no words of
 * its own. The review and the grade of such a place are kept as those of any
 * other are, under that segment and a key that names the segments.
 */
export function orderOutlines(orders: readonly OrderVariant[]): SegmentOutline[] {
  return orders.map((order, k) => ({
    segmentId: order.segments[0]!,
    segments: order.segments.map((segmentId) => ({ segmentId, printed: true })),
    sites: [
      {
        index: orderSiteIndex(k),
        baseFrom: 0,
        baseTo: 0,
        tokens: [],
        key: orderVariantKey(order),
        segments: [...order.segments],
        needs: true,
        ...(order.minor ? { minor: true as const } : {}),
      },
    ],
    drift: [],
  }));
}

/**
 * Whether a place is reviewed: its key is kept under the segment it stands
 * in, or under another segment of its passage (where the passages were
 * drawn otherwise when it was reviewed).
 */
export function isReviewedIn(
  outline: Pick<SegmentOutline, 'segments'>,
  key: string,
  reviewed: { get(segmentId: Id): { has(key: string): boolean } | undefined },
): boolean {
  return outline.segments.some((s) => reviewed.get(s.segmentId)?.has(key) === true);
}

/** Whether a place is left to review: something at it is open, it is not judged minor, and it is not reviewed. */
export function isToReview(
  outline: Pick<SegmentOutline, 'segments'>,
  site: SiteOutline,
  reviewed: Parameters<typeof isReviewedIn>[2],
): boolean {
  return site.needs && !site.minor && !isReviewedIn(outline, site.key, reviewed);
}

/** How many places in the outlines still need the editor's attention, those of the order of segments among them. */
export function countNeeding(
  outlines: Record<Id, SegmentOutline>,
  reviewed: Map<Id, Set<string>>,
  orders: readonly SegmentOutline[] = [],
): number {
  let n = 0;
  for (const outline of [...Object.values(outlines), ...orders])
    for (const site of outline.sites) if (isToReview(outline, site, reviewed)) n++;
  return n;
}
