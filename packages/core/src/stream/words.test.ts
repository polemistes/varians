import { describe, expect, it } from 'vitest';
import { sequentialIds } from '../ids.ts';
import type { Mark, Stream, Token } from './items.ts';
import { fromText } from './text.ts';
import {
  coversWord,
  lines,
  partsReadApart,
  readingsOfParts,
  runsBySegment,
  runsOfSegment,
  segmentIds,
  segmentRuns,
  segmentUnits,
  units,
  wordAround,
  words,
} from './words.ts';

function withSegments(): Stream {
  const s = fromText('μῆνιν ἄειδε θεὰ\nοὐλομένην ἣ\nπολλὰς δ᾽', {
    lang: 'grc',
    ids: sequentialIds(),
  });
  // t1 t2 t3 | t4 (break) t5 t6 | t7 (break) t8 t9
  (s.items[0] as { segment?: unknown }).segment = { segmentId: 's1' };
  (s.items[4] as { segment?: unknown }).segment = { segmentId: 's2' };
  (s.items[7] as { segment?: unknown }).segment = { segmentId: 's3' };
  return s;
}

describe('words', () => {
  it('reads one token as one word and joined tokens as one word across a break', () => {
    const s = fromText('ἄνδ-\nρα μοι', { lang: 'grc', ids: sequentialIds(), hyphenJoins: true });
    const w = words(s);
    expect(w.map((x) => x.form)).toEqual(['ἄνδρα', 'μοι']);
    expect(w[0]!.tokens.map((t) => t.id)).toEqual(['t1', 't3']);
  });

  it('uses the first token’s read form for the whole word', () => {
    const s = fromText('ἄνδ-\nρα', { lang: 'grc', ids: sequentialIds(), hyphenJoins: true });
    (s.items[0] as { norm?: string }).norm = 'ἄνδρας';
    expect(words(s)[0]!.norm).toBe('ἄνδρας');
  });
});

describe('segmentRuns', () => {
  it('divides a stream at its segment starts', () => {
    const runs = segmentRuns(withSegments());
    expect(runs.map((r) => [r.segmentId, r.from, r.to])).toEqual([
      ['s1', 0, 4],
      ['s2', 4, 7],
      ['s3', 7, 9],
    ]);
    expect(segmentIds(withSegments())).toEqual(['s1', 's2', 's3']);
  });

  it('treats text before the first start as unassigned', () => {
    const s = fromText('a b\nc', { lang: 'en', ids: sequentialIds() });
    (s.items[3] as { segment?: unknown }).segment = { segmentId: 's1' };
    expect(segmentRuns(s).map((r) => r.segmentId)).toEqual([null, 's1']);
  });

  it('orders a segment’s runs by part, not by position', () => {
    const s = fromText('one two three four', { lang: 'en', ids: sequentialIds() });
    (s.items[0] as { segment?: unknown }).segment = { segmentId: 's1', part: 2 };
    (s.items[2] as { segment?: unknown }).segment = { segmentId: 's1', part: 1 };
    expect(runsOfSegment(s, 's1').map((r) => r.from)).toEqual([2, 0]);
    expect(segmentUnits(s, 's1').map((u) => u.text)).toEqual(['three', 'four', 'one', 'two']);
  });
});

describe('runsBySegment', () => {
  it('gives each segment the runs runsOfSegment gives it, and none to unassigned text', () => {
    const s = fromText('x y\none two three four five', { lang: 'en', ids: sequentialIds() });
    // Unassigned text first, then s1 in parts 2 and 1 and s2 between them.
    (s.items[3] as { segment?: unknown }).segment = { segmentId: 's1', part: 2 };
    (s.items[4] as { segment?: unknown }).segment = { segmentId: 's2' };
    (s.items[5] as { segment?: unknown }).segment = { segmentId: 's1', part: 1 };
    const index = runsBySegment(s);
    expect([...index.keys()]).toEqual(['s1', 's2']);
    for (const id of ['s1', 's2']) expect(index.get(id)).toStrictEqual(runsOfSegment(s, id));
    expect(index.get('s1')!.map((r) => r.from)).toEqual([5, 3]);
    expect(runsBySegment({ items: [] }).size).toBe(0);
  });
});

describe('units', () => {
  it('divides a read form with spaces into several units sharing the token', () => {
    const s = fromText('ΚΑΓΩ εἶπον', { lang: 'grc', ids: sequentialIds() });
    (s.items[0] as { norm?: string }).norm = 'καὶ ἐγώ';
    const u = units(s, 0, s.items.length);
    expect(u.map((x) => x.text)).toEqual(['καὶ', 'ἐγώ', 'εἶπον']);
    expect(u[0]!.tokenIds).toEqual(['t1']);
    expect(u[1]!.tokenIds).toEqual(['t1']);
  });

  it('leaves out words the scribe deleted, and in the original state words the scribe added', () => {
    const s = fromText('a b c', { lang: 'en', ids: sequentialIds() });
    (s.items[1] as { marks?: unknown }).marks = [{ kind: 'del' }];
    (s.items[2] as { marks?: unknown }).marks = [{ kind: 'add', attrs: { place: 'above' } }];
    expect(units(s, 0, 3).map((u) => u.text)).toEqual(['a', 'c']);
    expect(units(s, 0, 3, 'original').map((u) => u.text)).toEqual(['a', 'b']);
  });

  it('takes a mark over all the letters of a word for a mark over the word, whatever punctuation stands beside them', () => {
    // ἐνθεῖν struck and ἐλθεῖν added, each marked in its letters alone, as a double click selects them.
    const text = (state: Parameters<typeof units>[3], ...marks: [number, Mark][]) => {
      const s = fromText('μόλις ἐνθεῖν. “ἐλθεῖν,” ἀλλʼ', { lang: 'grc', ids: sequentialIds() });
      for (const [at, mark] of marks) (s.items[at] as Token).marks = [mark];
      return units(s, 0, s.items.length, state).map((u) => u.text);
    };
    const struck: [number, Mark] = [1, { kind: 'del', from: 0, to: 6 }];
    const added: [number, Mark] = [2, { kind: 'add', from: 1, to: 7 }];
    expect(text('corrected', struck, added)).toEqual(['μόλις', '“ἐλθεῖν,”', 'ἀλλʼ']);
    expect(text('original', struck, added)).toEqual(['μόλις', 'ἐνθεῖν.', 'ἀλλʼ']);
    // The mark of elision is no letter either; and the stop marked with the letters is as before.
    expect(text('corrected', [3, { kind: 'del', from: 0, to: 3 }])).toHaveLength(3);
    expect(text('corrected', [1, { kind: 'del', from: 0, to: 7 }])).toHaveLength(3);
    // One letter less is a correction inside the word, and so is the stop alone.
    expect(text('corrected', [1, { kind: 'del', from: 1, to: 6 }])).toHaveLength(4);
    expect(text('corrected', [1, { kind: 'del', from: 6, to: 7 }])).toHaveLength(4);
  });

  it('asks for the whole of a form without letters', () => {
    expect(coversWord({ kind: 'del', from: 0, to: 1 }, '—.')).toBe(false);
    expect(coversWord({ kind: 'del', from: 0, to: 2 }, '—.')).toBe(true);
    // A point in a word covers nothing of it.
    expect(coversWord({ kind: 'gap', from: 2, to: 2 }, 'μῆνιν')).toBe(false);
  });

  it('reads the variants noted in the carrier in place of the words they concern', () => {
    const s = fromText('a b c d e', { lang: 'en', ids: sequentialIds() });
    const variant = (group: string, reading: string) => ({
      kind: 'variant',
      attrs: { group, reading, place: 'margin' },
    });
    (s.items[1] as { marks?: unknown }).marks = [variant('g1', 'x y z')];
    (s.items[2] as { marks?: unknown }).marks = [variant('g1', 'x y z')];
    (s.items[4] as { marks?: unknown }).marks = [{ kind: 'del' }];
    const u = units(s, 0, s.items.length, 'variant');
    expect(u.map((x) => x.text)).toEqual(['a', 'x', 'y', 'z', 'd']);
    expect(u[1]!.tokenIds).toEqual(['t2', 't3']);
    // The other states do not see the variant.
    expect(units(s, 0, s.items.length).map((x) => x.text)).toEqual(['a', 'b', 'c', 'd']);
    expect(units(s, 0, s.items.length, 'original').map((x) => x.text)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('reads nothing for a variant that leaves the words out, and keeps neighbouring variants apart', () => {
    const s = fromText('a b c d', { lang: 'en', ids: sequentialIds() });
    (s.items[1] as { marks?: unknown }).marks = [
      { kind: 'variant', attrs: { group: 'g1', reading: '', place: 'interlinear' } },
    ];
    (s.items[2] as { marks?: unknown }).marks = [
      { kind: 'variant', attrs: { group: 'g2', reading: 'q', place: 'margin' } },
    ];
    expect(units(s, 0, s.items.length, 'variant').map((x) => x.text)).toEqual(['a', 'q', 'd']);
  });

  it('reads a variant across a line break once, where its span begins', () => {
    const s = fromText('a b\nc d', { lang: 'en', ids: sequentialIds() });
    const mark = { kind: 'variant', attrs: { group: 'g', reading: 'bc', place: 'margin' } };
    const tokens = s.items.filter((i) => i.kind === 'token');
    (tokens[1] as { marks?: unknown }).marks = [mark];
    (tokens[2] as { marks?: unknown }).marks = [mark];
    expect(units(s, 0, s.items.length, 'variant').map((x) => x.text)).toEqual(['a', 'bc', 'd']);
    // A stretch that begins inside the span leaves the variant to the stretch where it begins.
    const second = s.items.indexOf(tokens[2]!);
    expect(units(s, second, s.items.length, 'variant').map((x) => x.text)).toEqual(['d']);
  });

  it('keeps a gap as a unit of its own', () => {
    const s = fromText('a c', { lang: 'en', ids: sequentialIds() });
    s.items.splice(1, 0, {
      kind: 'object',
      id: 'g1',
      type: 'gap',
      attrs: { reason: 'lost', quantity: 3 },
    });
    const u = units(s, 0, 3);
    expect(u.map((x) => x.text)).toEqual(['a', '', 'c']);
    expect(u[1]!.gap?.id).toBe('g1');
  });

  it('counts a word that a gap breaks with the gap, and reads nothing of it', () => {
    const s = fromText('a bc d e', { lang: 'en', ids: sequentialIds() });
    const tokens = s.items.filter((i) => i.kind === 'token');
    const lost = { reason: 'lost', unit: 'character', quantity: 2 };
    (tokens[1] as { marks?: unknown }).marks = [{ kind: 'gap', from: 0, to: 0, attrs: lost }];
    // A gap as a range would be a mark over letters, which no gap is: only the point breaks the word.
    (tokens[3] as { marks?: unknown }).marks = [{ kind: 'unclear', from: 0, to: 1 }];
    const u = units(s, 0, s.items.length);
    expect(u.map((x) => x.text)).toEqual(['a', '', 'd', 'e']);
    expect(u[1]!.gap).toMatchObject({ type: 'gap', attrs: lost });
    // Beside a gap that stands between the words it is one gap, not two.
    s.items.splice(s.items.indexOf(tokens[1]!), 0, {
      kind: 'object',
      id: 'g1',
      type: 'gap',
      attrs: { reason: 'lost', quantity: 5 },
    });
    const beside = units(s, 0, s.items.length);
    expect(beside.map((x) => x.text)).toEqual(['a', '', 'd', 'e']);
    expect(beside[1]!.gap?.id).toBe('g1');
  });
});

describe('lines', () => {
  it('finds the lines between breaks', () => {
    const s = withSegments();
    const l = lines(s);
    expect(l.map((x) => [x.from, x.to])).toEqual([
      [0, 3],
      [4, 6],
      [7, 9],
    ]);
    expect(l[1]!.opener?.kind).toBe('break');
  });
});

describe('units: states by stage and by hand', () => {
  it('applies the corrections of the stages up to the one asked, and those of the hands named', () => {
    const s = fromText('a b c d', { lang: 'en', ids: sequentialIds() });
    // b added by hand h2 at stage 2; c deleted by the scribe (h1) at stage 1; d deleted by an unknown hand, no stage.
    (s.items[1] as { marks?: unknown }).marks = [{ kind: 'add', attrs: { hand: 'h2', seq: 2 } }];
    (s.items[2] as { marks?: unknown }).marks = [{ kind: 'del', attrs: { hand: 'h1', seq: 1 } }];
    (s.items[3] as { marks?: unknown }).marks = [{ kind: 'del' }];
    const text = (state: Parameters<typeof units>[3]) =>
      units(s, 0, s.items.length, state)
        .map((u) => u.text)
        .join(' ');
    expect(text('corrected')).toBe('a b');
    expect(text('original')).toBe('a c d');
    expect(text({ kind: 'stage', upTo: 1 })).toBe('a d');
    expect(text({ kind: 'stage', upTo: 2 })).toBe('a b d');
    expect(text({ kind: 'hand', hands: ['h2'] })).toBe('a b c d');
    expect(text({ kind: 'hand', hands: ['h1', 'scribe'] })).toBe('a d');
    expect(text({ kind: 'hand', hands: ['other'] })).toBe('a c d');
  });

  it('are the same wherever the words added are said to stand', () => {
    const read = (place?: string) => {
      const s = fromText('a b c d', { lang: 'en', ids: sequentialIds() });
      const attrs = { hand: 'h2', seq: 1, ...(place ? { place } : {}) };
      (s.items[1] as Token).marks = [{ kind: 'subst' }, { kind: 'del', attrs: { hand: 'h2' } }];
      (s.items[2] as Token).marks = [{ kind: 'subst' }, { kind: 'add', attrs }];
      (s.items[3] as Token).marks = [{ kind: 'add', attrs }];
      const states: Parameters<typeof units>[3][] = [
        'corrected',
        'original',
        'variant',
        { kind: 'stage', upTo: 1 },
        { kind: 'hand', hands: ['h2'] },
      ];
      return states.map((state) => units(s, 0, s.items.length, state));
    };
    for (const place of ['inline', 'above', 'margin', 'overstrike'])
      expect(read(place)).toEqual(read());
  });
});

describe('how a divided word is read', () => {
  /** φιλ-τάτη on two lines, with these read forms of its two parts. */
  const divided = (first?: string, second?: string): Stream => ({
    items: [
      { kind: 'token', id: 'a', form: 'ΦΙΛ', joinNext: true, ...(first ? { norm: first } : {}) },
      { kind: 'break', id: 'b', type: 'line' },
      { kind: 'token', id: 'c', form: 'ΤΑΤΗ', ...(second ? { norm: second } : {}) },
      { kind: 'token', id: 'd', form: 'ΤΙ' },
    ],
  });
  const read = (stream: Stream) => words(stream).map((word) => word.norm);

  it('is by its parts where a part after the first has a read form, and by the first where that alone has one', () => {
    expect(read(divided())).toEqual(['ΦΙΛΤΑΤΗ', 'ΤΙ']);
    expect(read(divided('φιλτάτη'))).toEqual(['φιλτάτη', 'ΤΙ']);
    expect(read(divided('φιλ', 'τάτη'))).toEqual(['φιλτάτη', 'ΤΙ']);
    expect(read(divided(undefined, 'τάτη'))).toEqual(['ΦΙΛτάτη', 'ΤΙ']);
  });

  it('divides over the parts as the letters do, or not at all', () => {
    const parts = (stream: Stream) => readingsOfParts(wordAround(stream, 'c'));
    expect(parts(divided('φιλτάτη'))).toEqual(['φιλ', 'τάτη']);
    expect(parts(divided('φιλ', 'τάτη'))).toEqual(['φιλ', 'τάτη']);
    expect(parts(divided('φιλή'))).toBeNull();
    expect(wordAround(divided(), 'a').map((t) => t.id)).toEqual(['a', 'c']);
    expect(wordAround(divided(), 'd').map((t) => t.id)).toEqual(['d']);
  });

  it('is written out for each part where one of them differs from what is written', () => {
    expect([...partsReadApart(divided('φιλ', 'ΤΑΤΗ'))]).toEqual(['a', 'c']);
    expect([...partsReadApart(divided('ΦΙΛ', 'ΤΑΤΗ'))]).toEqual([]);
    expect([...partsReadApart(divided('φιλτάτη'))]).toEqual([]);
  });
});
