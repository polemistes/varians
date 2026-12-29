import { describe, expect, it } from 'vitest';
import {
  collate,
  fromText,
  sequentialIds,
  units,
  type Attachment,
  type OrderVariant,
  type Token,
} from '@varians/core';
import type { VariantContext } from '$lib/reader/variant';
import { nameOfVariant } from './judgements.ts';
import { countNeeding, orderOutlines, outlineOf, type SegmentOutline } from './outline.ts';
import type { SegmentViewClient, SiglumClient } from './types.ts';
import {
  EVERY_VARIANT_TO_REVIEW,
  filterVariants,
  judgedVariant,
  ordersWithReadings,
  siglaText,
  variantEntries,
  withGrades,
  withReadings,
  type VariantFilter,
} from './variant-list.ts';

/** A verse of the edition as a passage by itself, and what the witnesses have of it. */
function passage(
  segmentId: string,
  text: string,
  witnesses: Record<string, string>,
  attachments: (site: number) => Attachment[] = () => [],
): SegmentViewClient {
  const stream = fromText(text, { lang: 'grc', ids: sequentialIds(`${segmentId}e`) });
  (stream.items[0] as Token).segment = { segmentId };
  const baseUnits = units(stream, 0, stream.items.length);
  const texts = Object.entries(witnesses).map(([siglum, words]) => {
    const s = fromText(words, { lang: 'grc', ids: sequentialIds(`${segmentId}${siglum}`) });
    // A state of a witness is a text of its own, under a siglum of its own.
    const id = siglum === 'R¹' ? 'tR:s0' : `t${siglum}`;
    return { id, siglum, units: units(s, 0, s.items.length) };
  });
  const collation = collate({ id: 'E', siglum: 'ed.', units: baseUnits }, texts);
  return {
    segmentId,
    label: segmentId.slice(1),
    segments: [
      { segmentId, label: segmentId.slice(1), from: 0, to: baseUnits.length, printed: true },
    ],
    collation,
    baseUnits,
    siteSegments: Object.fromEntries(collation.sites.map((s) => [s.index, [segmentId]])),
    entries: [],
    attachments: Object.fromEntries(collation.sites.map((s, k) => [s.index, attachments(k)])),
    unplaced: [],
    absent: [],
    notes: [],
  };
}

const witness = (siglum: string, more: Partial<SiglumClient> = {}): SiglumClient => ({
  siglum,
  witnessId: `w${siglum}`,
  witnessName: `Codex ${siglum}`,
  transcriptionId: `t${siglum}`,
  description: null,
  ...more,
});
const sigla = [
  witness('R', { states: [{ kind: 'original', siglum: 'R¹' }] }),
  witness('V'),
  witness('G'),
  witness('Sch', { transcriptionId: null }),
];
const labelOf = { s1: '1', s2: '2', s3: '3', s4: '4' };
const context: VariantContext = {
  sigla,
  labelOf,
  order: ['s1', 's2', 's3', 's4'],
  groups: [{ siglum: 'x', members: ['V', 'G'] }],
};

const passages = [
  passage('s1', 'ἢ λαμπρόν τι καθήμεθα', {
    R: 'ἢ λάμπρον τι, καθήμεθα',
    'R¹': 'ἢ λαμπρόν τι καθήμεσθα',
    V: 'ἢ λαμπρόν τι καθήμεθα',
    G: 'ἢ λαμπρόν τι καθήμεθα',
  }),
  passage(
    's2',
    'ἐς ξυνουσίαν δόρυ',
    {
      R: 'ἐς ξυνουσίαν ξίφος',
      V: 'εἰς συνουσίαν δόρυ',
      G: 'εἰς συνουσίαν δόρυ',
    },
    (k) =>
      k === 2
        ? [
            {
              kind: 'conjecture',
              id: 'c',
              text: 'Σπάθην',
              name: 'Bentley',
              conjectureKind: 'substitution',
            },
            { kind: 'reported', id: 'r', text: 'σάκος', name: 'Sch', source: '(Dindorf)' },
          ]
        : [],
  ),
  passage('s3', 'ταῦτα', { R: 'ταῦτα', V: 'ταῦτα', G: 'ταῦτα' }),
  passage('s4', 'κροκωτὸν ἄρα', { R: 'κροκωτὸν ἄρα νὴ τὼ θεώ', V: 'κροκωτὸν ἄρα', G: 'ἄρα' }),
];
const outlines: Record<string, SegmentOutline> = Object.fromEntries(
  passages.map((p) => [p.segmentId, withReadings(outlineOf(p), p, context)]),
);
const transposed: OrderVariant = {
  far: false,
  segments: ['s2', 's3'],
  readings: [
    { base: true, segments: ['s2', 's3'], textIds: ['tV', 'tG'], sigla: ['V', 'G'] },
    { base: false, segments: ['s3', 's2'], textIds: ['tR'], sigla: ['R'] },
  ],
};
const orders = ordersWithReadings(orderOutlines([transposed]), {
  ...context,
  orders: [transposed],
});

const entriesOf = (reviewed: Record<string, string[]> = {}, given = outlines) =>
  variantEntries(
    ['s1', 's2', 's3', 's4'],
    given,
    orders,
    new Map(Object.entries(reviewed).map(([id, keys]) => [id, new Set(keys)] as const)),
    labelOf,
  );
const entries = entriesOf();
/** An entry as one reads it: "2 ξυνουσίαν R · συνουσίαν V G". */
const said = (list: typeof entries) =>
  list.map(
    (entry) =>
      `${entry.label} ${entry.readings
        .map((x) =>
          [x.lead, x.words, siglaText(x), x.besides && `(${x.besides})`].filter(Boolean).join(' '),
        )
        .join(' · ')}`,
  );
const filtered = (filter: Partial<VariantFilter>, of = entries) =>
  said(filterVariants(of, { ...EVERY_VARIANT_TO_REVIEW, show: 'all', ...filter }));

describe('the list of every variant', () => {
  it('has them in the order of the text, the edition’s reading first, with the sigla and what else a reading rests on', () => {
    expect(said(entries)).toEqual([
      '1 λαμπρόν R¹ V G · λάμπρον R',
      '1 τι R¹ V G · τι, R',
      '1 καθήμεθα R V G · καθήμεσθα R¹',
      '2 ἐς R · εἰς V G',
      '2 ξυνουσίαν R · συνουσίαν V G',
      '2 δόρυ V G · ξίφος R · σάκος (Sch reported, Dindorf) · Σπάθην (Bentley, conjecture)',
      // The order of verses stands with the first of them, as one steps to it.
      '2 2 3 V G · 3 2 R',
      '4 κροκωτὸν R V · notIn G',
      '4 notIn V G · νὴ τὼ θεώ R',
    ]);
  });

  it('gathers a group under its siglum where all its members have the reading', () => {
    const [, , , ἐς] = entries;
    expect(siglaText(ἐς!.readings[1]!, context.groups)).toBe('x (V G)');
    expect(siglaText({ sigla: ['R', 'V'] }, context.groups)).toBe('R V');
  });

  it('is of what the outlines have, once the readings are there', () => {
    const [plain] = passages;
    const bare = variantEntries(['s1'], { s1: outlineOf(plain!) }, [], new Map(), labelOf);
    expect(bare).toEqual([]);
    // Without its words in the text a variant is in no list.
    expect(variantEntries(['s4'], outlines, orders, new Map(), labelOf)).toHaveLength(2);
  });
});

describe('what the list shows', () => {
  it('finds letters in any reading, whatever their accents, breathings, capitals and punctuation', () => {
    expect(filtered({ search: 'ΛΑΜΠΡΟΝ' })).toEqual(['1 λαμπρόν R¹ V G · λάμπρον R']);
    expect(filtered({ search: 'σπαθη' })).toHaveLength(1);
    expect(filtered({ search: 'νὴ τω' })).toEqual(['4 notIn V G · νὴ τὼ θεώ R']);
    expect(filtered({ search: ' εις ' })).toEqual(['2 ἐς R · εἰς V G']);
    expect(filtered({ search: 'ουδεν' })).toEqual([]);
    expect(filtered({ search: ' ' })).toHaveLength(entries.length);
    // Punctuation is not searched for: alone, it is found nowhere, and does not leave everything listed.
    expect(filtered({ search: ',' })).toEqual([]);
  });

  it('has those left to review, all, or the minor ones', () => {
    const [first, second] = entries;
    const names = new Map([[second!.id, true]]);
    const reviewed = { s1: [first!.ref.site.key], s2: ['order:s2,s3'] };
    const list = entriesOf(reviewed, withGrades(outlines, names));
    const shown = (show: VariantFilter['show']) =>
      filterVariants(list, { ...EVERY_VARIANT_TO_REVIEW, show }).map((x) => x.id);
    expect(shown('all')).toEqual(entries.map((x) => x.id));
    expect(shown('minor')).toEqual([second!.id]);
    expect(shown('toReview')).toEqual(
      entries.filter((x) => x !== first && x !== second && x.ref.site.index >= 0).map((x) => x.id),
    );
    // As many as the band counts.
    const sets = new Map(Object.entries(reviewed).map(([id, keys]) => [id, new Set(keys)]));
    expect(countNeeding(withGrades(outlines, names), sets, orders)).toBe(shown('toReview').length);
  });

  it('has one kind or either, and the order of verses, which has none, only with either', () => {
    const interpretative = filtered({ kind: 'interpretative' });
    expect(interpretative).toEqual(['1 λαμπρόν R¹ V G · λάμπρον R', '1 τι R¹ V G · τι, R']);
    const textual = filtered({ kind: 'textual' });
    expect(textual).toHaveLength(entries.length - interpretative.length - 1);
    expect(textual.some((x) => x.startsWith('2 2 3'))).toBe(false);
  });

  it('has those at which a witness departs from the text, a state of it and a report of it by their own sigla', () => {
    expect(filtered({ witness: 'V' })).toEqual([
      '2 ἐς R · εἰς V G',
      '2 ξυνουσίαν R · συνουσίαν V G',
    ]);
    expect(filtered({ witness: 'R¹' })).toEqual(['1 καθήμεθα R V G · καθήμεσθα R¹']);
    expect(filtered({ witness: 'Sch' })).toHaveLength(1);
    expect(filtered({ witness: 'R', search: 'δορυ' })).toHaveLength(1);
  });
});

describe('judging many', () => {
  it('changes the grade of those named and leaves the rest as it was', () => {
    const [first, , , fourth] = entries;
    const marked = withGrades(outlines, new Map([first!, fourth!].map((x) => [x.id, true])));
    const minor = Object.values(marked).flatMap((o) =>
      o.sites.filter((s) => s.minor).map((s) => nameOfVariant(judgedVariant(o, s))),
    );
    expect(minor).toEqual([first!.id, fourth!.id]);
    expect(marked.s4).toBe(outlines.s4);
    // The readings are the same ones, and what is taken back is as it was, still open to review.
    expect(marked.s1!.sites[0]!.readings).toBe(outlines.s1!.sites[0]!.readings);
    const back = withGrades(marked, new Map([first!, fourth!].map((x) => [x.id, false])));
    expect(back).toEqual(outlines);
    expect(withGrades(outlines, new Map([[first!.id, false]])).s1).toBe(outlines.s1);
  });
});
