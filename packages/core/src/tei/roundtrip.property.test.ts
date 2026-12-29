import { describe, expect, it } from 'vitest';
import { sequentialIds } from '../ids.ts';
import {
  isBreak,
  isObj,
  isToken,
  isUnassigned,
  type Item,
  type Mark,
  type Stream,
  type Token,
} from '../stream/items.ts';
import {
  RUNS,
  pageIds,
  picture,
  randomMarks,
  randomStream,
  runProperty,
  shrinkStream,
  withUnassigned,
  WORDS,
  type MarkKind,
  type Property,
  type Rng,
} from '../testing/random.ts';
import { correctionPairs, correctionSide } from '../stream/correction.ts';
import { exportTranscriptionTei, type ExportPage } from './export.ts';
import { importTei } from './import.ts';

/** What a transcript may hold, by TEI: no `supplied`, `surplus` or `corr`, which an editor adds. */
const MARKS: MarkKind[] = [
  'unclear',
  'damage',
  'hi',
  'abbr',
  'del',
  'add',
  'gap',
  'handShift',
  'space',
  'sic',
  'orig',
  'crux',
];

/** Words with what XML must escape, and with letters outside the basic plane. */
const WORDS_WITH_SIGNS = [...WORDS, 'a&b', 'x<y>', '"q"', "d'e", 'ἄ̓ι', '𐅀x'];

const SEGMENT_LABELS: Record<string, string> = { s1: '1.1', s2: '1.2', s3: '1.3', s4: '1.4' };

const PAGES: ExportPage[] = pageIds(3).map((id, k) => ({ id, label: `${12 + k}r` }));

/** A mark over every letter of the token is the mark of the whole token. */
function canonicalMarks(form: string, marks: Mark[]): Mark[] {
  const length = Array.from(form).length;
  return marks.map((mark) => {
    if (mark.from === 0 && mark.to === length) {
      const { from: _from, to: _to, ...rest } = mark;
      return rest;
    }
    return mark;
  });
}

function sortedMarks(marks: Mark[] | undefined): Mark[] | undefined {
  if (!marks) return undefined;
  return [...marks].sort(
    (a, b) =>
      (a.from ?? -1) - (b.from ?? -1) ||
      (a.to ?? -1) - (b.to ?? -1) ||
      a.kind.localeCompare(b.kind),
  );
}

/** What the round trip must keep: everything but ids, page ids and segment ids. */
function essence(items: Item[]): unknown[] {
  return items.map((item) => {
    if (isToken(item)) {
      const out: Record<string, unknown> = { form: item.form };
      if (item.norm !== undefined) out.norm = item.norm;
      if (item.joinNext) out.joinNext = true;
      if (item.unassigned) out.unassigned = true;
      const marks = sortedMarks(item.marks && canonicalMarks(item.form, item.marks));
      if (marks) out.marks = marks;
      return out;
    }
    if (isBreak(item)) {
      const out: Record<string, unknown> = { break: item.type };
      if (item.type !== 'page' && item.label !== undefined) out.label = item.label;
      return out;
    }
    const out: Record<string, unknown> = { object: item.type };
    if (item.attrs) out.attrs = item.attrs;
    if (item.text !== undefined) out.text = item.text;
    if (item.unassigned) out.unassigned = true;
    return out;
  });
}

/**
 * Where the text of each segment begins, by item index and label (null: text
 * of no segment). A start on unassigned words is that of the next item after
 * them, or their own where the segment has nothing else; and where a segment
 * begins anew after them and is the one before them, it only goes on.
 */
function beginnings(items: Item[], startAt: (index: number) => string | null | undefined) {
  const out: [number, string | null][] = [];
  let inForce: string | null = null;
  let waiting: { index: number; label: string | null } | undefined;
  let afterUnassigned = false;
  const begin = (index: number, label: string | null) => {
    if (label !== null || inForce !== null) out.push([index, label]);
    inForce = label;
  };
  items.forEach((item, index) => {
    if (isBreak(item)) return;
    const label = startAt(index);
    // Named again after unassigned words, the segment before them goes on.
    const again = afterUnassigned && label === (waiting ? waiting.label : inForce);
    if (label !== undefined && !again) {
      if (waiting) begin(waiting.index, waiting.label);
      waiting = { index, label };
    }
    if (isUnassigned(item)) {
      afterUnassigned = true;
      return;
    }
    if (waiting && !(afterUnassigned && waiting.label === inForce)) begin(index, waiting.label);
    waiting = undefined;
    if (isToken(item) || item.type === 'gap') afterUnassigned = false;
  });
  if (waiting)
    begin((waiting as { index: number }).index, (waiting as { label: string | null }).label);
  return out;
}

/** The starts of labelled segments: item index and label. */
function labelledStarts(stream: Stream): [number, string][] {
  const out: [number, string][] = [];
  stream.items.forEach((item, index) => {
    const segmentId = isBreak(item) ? undefined : item.segment?.segmentId;
    const label =
      segmentId === null || segmentId === undefined ? undefined : SEGMENT_LABELS[segmentId];
    if (label !== undefined) out.push([index, label]);
  });
  return out;
}

/** A transcript: the kinds of items a witness's transcript holds, written in a way TEI can say. */
function generateTranscript(
  rng: Rng,
  size: number,
  options: { joins?: boolean; marks?: readonly MarkKind[]; separators?: boolean } = {},
): Stream {
  const marks = options.marks ?? MARKS;
  const stream = randomStream(rng, {
    size,
    marks,
    norms: true,
    joins: options.joins ?? true,
    parts: 'none',
    pages: rng.chance(0.5) ? PAGES.map((p) => p.id) : [],
    objects: true,
    words: WORDS_WITH_SIGNS,
  });
  const items: Item[] = stream.items.map((item): Item => {
    if (isToken(item)) {
      const token = { ...item };
      delete token.unchecked;
      if (!options.separators) delete token.sep;
      // A normalized form that is the written form is no normalization.
      if (token.norm === token.form) delete token.norm;
      // One mark of each kind: two of the same kind over the same letters are one mark.
      if (token.marks) {
        const seen = new Set<string>();
        const kept = token.marks.filter((m) => !seen.has(m.kind) && !!seen.add(m.kind));
        if (kept.length > 0) token.marks = kept;
        else delete token.marks;
      }
      return token;
    }
    if (isObj(item)) {
      const obj = { ...item };
      // A lacuna is an edition's object; a transcript has gaps.
      if (obj.type === 'lacuna') obj.type = 'gap';
      if (obj.type === 'gap') obj.attrs = { reason: 'lost', quantity: 3, unit: 'character' };
      else if (obj.type === 'space') obj.attrs = { quantity: 2, unit: 'character' };
      else if (obj.type === 'note') {
        obj.attrs = { place: 'margin' };
        obj.text = 'a note';
      } else if (obj.type === 'paratext') {
        obj.attrs = { type: 'head' };
        obj.text = 'a head';
      } else if (obj.type === 'figure') {
        obj.text = 'a drawing';
        delete obj.attrs;
      } else if (obj.type === 'mark') {
        obj.attrs = { g: 'stauros' };
        delete obj.text;
      }
      return obj;
    }
    return item;
  });
  return { items };
}

/**
 * Streams with the cases already found left out, so that the next kind can be
 * looked for (each is the subject of a test of its own): `joins` keeps a join
 * only where a token follows, after line, column or page breaks; `spaces` takes
 * away a `space` mark at the edge of a word.
 */
interface Tidy {
  joins?: boolean;
  /** No join between two tokens with nothing between them. */
  adjacent?: boolean;
  spaces?: boolean;
  /** No line or paragraph break at the start or after another break; no line break before a paragraph break. */
  breaks?: boolean;
  /** A paratext object stands at the start of a line. */
  paratext?: boolean;
}

function tidy(stream: Stream, how: Tidy): Stream {
  let items = stream.items;
  if (how.spaces) {
    items = items.map((item) => {
      if (!isToken(item) || !item.marks) return item;
      const length = Array.from(item.form).length;
      const kept = item.marks.filter(
        (m) => !(m.kind === 'space' && (m.from === 0 || m.from === length)),
      );
      if (kept.length === item.marks.length) return item;
      const { marks: _marks, ...rest } = item;
      return kept.length > 0 ? { ...rest, marks: kept } : rest;
    });
  }
  if (how.joins) {
    items = items.map((item, i) => {
      if (!isToken(item) || !item.joinNext) return item;
      let k = i + 1;
      while (
        k < items.length &&
        isBreak(items[k]!) &&
        items[k]!.kind === 'break' &&
        (items[k] as { type: string }).type !== 'paragraph'
      )
        k++;
      if (k < items.length && isToken(items[k]!)) return item;
      const { joinNext: _joinNext, ...rest } = item;
      return rest;
    });
  }
  if (how.adjacent) {
    items = items.map((item, i) => {
      if (!isToken(item) || !item.joinNext || !isToken(items[i + 1])) return item;
      const { joinNext: _joinNext, ...rest } = item;
      return rest;
    });
  }
  if (how.breaks) {
    const kept: Item[] = [];
    items.forEach((item, i) => {
      if (isBreak(item) && (item.type === 'line' || item.type === 'paragraph')) {
        const before = kept[kept.length - 1];
        const next = items[i + 1];
        if (before === undefined || isBreak(before)) return;
        if (item.type === 'line' && isBreak(next) && next.type === 'paragraph') return;
      }
      kept.push(item);
    });
    items = kept;
  }
  if (how.paratext) {
    const lined: Item[] = [];
    for (const item of items) {
      const before = lined[lined.length - 1];
      if (isObj(item) && item.type === 'paratext' && before !== undefined && !isBreak(before))
        lined.push({ kind: 'break', id: `${item.id}-line`, type: 'line' });
      lined.push(item);
    }
    items = lined;
  }
  return { items };
}

interface TeiCase {
  stream: Stream;
  words: boolean;
}

function show(c: TeiCase): string {
  return `words: ${c.words}\nstream: ${picture(c.stream)}\nmarks: ${JSON.stringify(c.stream.items.filter(isToken).flatMap((t) => (t.marks ? [[t.id, t.marks]] : [])))}`;
}

function* shrink(c: TeiCase, how: Tidy = {}): Generator<TeiCase> {
  for (const stream of shrinkStream(c.stream)) yield { ...c, stream: tidy(stream, how) };
  // Fewer marks on a token.
  for (let i = 0; i < c.stream.items.length; i++) {
    const item = c.stream.items[i]!;
    if (!isToken(item) || !item.marks || item.marks.length < 2) continue;
    for (let k = 0; k < item.marks.length; k++) {
      const items = c.stream.items.slice();
      items[i] = { ...item, marks: item.marks.filter((_, j) => j !== k) };
      yield { ...c, stream: { items } };
    }
  }
}

function roundTrip(c: TeiCase) {
  const xml = exportTranscriptionTei({
    stream: c.stream,
    title: 'T',
    pages: PAGES,
    segmentLabels: SEGMENT_LABELS,
    words: c.words,
    regularizations: true,
  });
  const result = importTei(xml, { ids: sequentialIds('r'), as: 'verbatim' });
  return { xml, result };
}

const property = (
  words: boolean,
  how: Tidy = {},
  options: Parameters<typeof generateTranscript>[2] = {},
): Property<TeiCase> => ({
  generate: (rng, size) => ({
    stream: tidy(generateTranscript(rng, size, options), how),
    words,
  }),
  show,
  shrink: (c) => shrink(c, how),
  check(c) {
    const { xml, result } = roundTrip(c);
    const body = xml.slice(xml.indexOf('<body>'), xml.indexOf('</body>'));
    expect(essence(result.stream.items), body).toStrictEqual(essence(c.stream.items));
    expect(
      result.segmentStarts.map((s) => [s.itemIndex, s.parts.at(-1)?.n]),
      'segment starts',
    ).toStrictEqual(labelledStarts(c.stream));
  },
});

/** The same with some words unassigned: which they are comes back, and where every segment begins. */
const unassigned = (words: boolean): Property<TeiCase> => ({
  ...property(words, ALL_TIDY),
  generate: (rng, size) => ({
    stream: tidy(withUnassigned(rng, generateTranscript(rng, size)), ALL_TIDY),
    words,
  }),
  check(c) {
    const { xml, result } = roundTrip(c);
    const body = xml.slice(xml.indexOf('<body>'), xml.indexOf('</body>'));
    const back = result.stream.items;
    expect(essence(back), body).toStrictEqual(essence(c.stream.items));
    const hints = new Map(result.segmentStarts.map((s) => [s.itemIndex, s.parts.at(-1)!.n]));
    expect(
      beginnings(back, (i) => {
        const item = back[i]!;
        return hints.get(i) ?? (!isBreak(item) && item.segment ? null : undefined);
      }),
      body,
    ).toStrictEqual(
      beginnings(c.stream.items, (i) => {
        const item = c.stream.items[i]!;
        const start = isBreak(item) ? undefined : item.segment;
        return start && (start.segmentId === null ? null : SEGMENT_LABELS[start.segmentId]!);
      }),
    );
  },
});

/** Runs of words made corrections: some deleted, then as many added or the other way round, a side of one hand or of two. */
function withCorrections(rng: Rng, stream: Stream): Stream {
  const items = stream.items.slice();
  const tokens = items.flatMap((item, i) => (isToken(item) ? [i] : []));
  for (let k = 0; k < tokens.length; ) {
    if (!rng.chance(0.3)) {
      k++;
      continue;
    }
    const sides = rng.chance(0.5) ? (['del', 'add'] as const) : (['add', 'del'] as const);
    for (const kind of sides) {
      for (let n = rng.between(1, 3); n > 0 && k < tokens.length; n--, k++) {
        const token = items[tokens[k]!] as Token;
        const others = (token.marks ?? []).filter((m) => m.kind !== 'del' && m.kind !== 'add');
        const attrs = rng.chance(0.6) ? { attrs: { hand: 'h2', seq: 1 } } : {};
        items[tokens[k]!] = { ...token, marks: [...others, { kind: 'subst' }, { kind, ...attrs }] };
      }
    }
  }
  return { items };
}

/** The same with corrections of words: which belong together comes back; of a word tied to none, that it is deleted or added. */
const corrections = (words: boolean): Property<TeiCase> => ({
  ...property(words, ALL_TIDY),
  generate: (rng, size) => ({
    stream: tidy(withCorrections(rng, generateTranscript(rng, size)), ALL_TIDY),
    words,
  }),
  check(c) {
    const { xml, result } = roundTrip(c);
    const body = xml.slice(xml.indexOf('<body>'), xml.indexOf('</body>'));
    const tied = correctionPairs(c.stream.items);
    const items = c.stream.items.map((item, i): Item => {
      if (!isToken(item) || !correctionSide(item)) return item;
      if (tied.some((pair) => i >= pair.from && i < pair.to)) return item;
      return { ...item, marks: item.marks!.filter((m) => m.kind !== 'subst') };
    });
    expect(essence(result.stream.items), body).toStrictEqual(essence(items));
    expect(correctionPairs(result.stream.items), body).toStrictEqual(tied);
    // TEI asks for both an addition and a deletion within every <subst>.
    for (const [, inside] of body.matchAll(/<subst>(.*?)<\/subst>/gsu))
      expect([/<add\b/u.test(inside!), /<del\b/u.test(inside!)], body).toEqual([true, true]);
  },
});

const ALL_TIDY: Tidy = { joins: true, adjacent: true, spaces: true, breaks: true, paratext: true };

/** A stream in a short notation, for the pinned counterexamples: a word, `/` `|` `¶` `#` a line, column, paragraph and page break, `H` a heading, `+` after a word joins it to the next, `@s1` begins segment s1, `{space:2}` a mark. */
function spec(text: string): Stream {
  let n = 0;
  const items: Item[] = text
    .split(' ')
    .filter(Boolean)
    .map((w): Item => {
      const id = `x${++n}`;
      if (w === '/') return { kind: 'break', id, type: 'line' };
      if (w === '|') return { kind: 'break', id, type: 'column' };
      if (w === '¶') return { kind: 'break', id, type: 'paragraph' };
      if (w === '#') return { kind: 'break', id, type: 'page', pageId: 'P1' };
      if (w === 'H')
        return { kind: 'object', id, type: 'paratext', attrs: { type: 'head' }, text: 'a head' };
      const token: Token = { kind: 'token', id, form: w.replace(/[+@{].*$/u, '') };
      if (w.includes('+')) token.joinNext = true;
      const start = /@(\w+)/u.exec(w);
      if (start) token.segment = { segmentId: start[1]! };
      const mark = /\{(\w+):(\d+)\}/u.exec(w);
      if (mark)
        token.marks = [
          { kind: mark[1]!, from: Number(mark[2]), to: Number(mark[2]), attrs: { quantity: 2 } },
        ];
      return token;
    });
  return { items };
}

describe('TEI round trip (random)', () => {
  it('tidy: gives back the same items apart from ids, with every word written as <w>', () => {
    runProperty('tei: round trip with words (tidy)', property(true, ALL_TIDY));
  });

  it('tidy: gives back the same items from the plain text form', () => {
    runProperty('tei: round trip as plain text (tidy)', property(false, ALL_TIDY));
  });

  it('gives back which words are unassigned, and where the segments around them begin', () => {
    runProperty('tei: round trip of unassigned words', unassigned(true));
    runProperty('tei: round trip of unassigned words as plain text', unassigned(false));
  });

  it('gives back which words a correction ties together', () => {
    runProperty('tei: round trip of corrections of words', corrections(true));
    runProperty('tei: round trip of corrections of words as plain text', corrections(false));
  });

  // The streams as they come, with nothing left out, do not all come back. Each
  // kind that does not has a pinned case below.
  it.fails('gives back the same items apart from ids, with every word written as <w>', () => {
    runProperty('tei: round trip with words', property(true));
  });

  it.fails('gives back the same items from the plain text form', () => {
    runProperty('tei: round trip as plain text', property(false));
  });

  // A word joined to the next, with nothing after it, is a transcript that ends
  // in a divided word (one page of a text). The join is written on the break that
  // follows (`<lb break="no"/>`), so the export puts one at the end, and the import
  // does not make a line of it. A line break that does stand there is written
  // as a second one.
  it('a join at the end of the stretch is kept', () => {
    property(true).check({ stream: spec('a+'), words: true });
    property(true).check({ stream: spec('a b+'), words: true });
    property(false).check({ stream: spec('a b+'), words: false });
  });
  it('a join before a line break at the end of the stretch is kept', () => {
    property(true).check({ stream: spec('a+ /'), words: true });
    property(false).check({ stream: spec('a b+ /'), words: false });
  });

  // A `space` mark (a vacat inside a word) at the start or the end of a word
  // is read back as a space object beside the word; between its letters it is a
  // mark again. Shrunk: `ab` with a space at 2.
  it.fails('a space mark at the edge of a word stays a mark', () => {
    property(true).check({ stream: spec('ab{space:2}'), words: true });
  });

  // A line break is not read back where it starts the text, stands after
  // another break or stands before a paragraph break (the importer takes it
  // for an empty line); likewise a paragraph break at the start or after
  // another break. Shrunk: `/ a`, `# / a`, `a / /`, `a / ¶ b`, `a ¶ ¶ b`,
  // `# ¶ a`. A page's first line is normally begun by a break after the page
  // break, so `# / a` is the usual shape of a page.
  for (const text of ['/ a', '# / a', '| / a', 'a / /', 'a / ¶ b', 'a ¶ ¶ b', '# ¶ a', 'a | ¶ b']) {
    it.fails(`empty lines are kept: ${text}`, () => {
      property(true).check({ stream: spec(text), words: true });
    });
  }

  // A paratext (a heading) that does not stand at the start of a line has a
  // line break put before it: `a H` comes back as `a / H`.
  it.fails('a heading after a word does not gain a line break', () => {
    property(true).check({ stream: spec('a H b'), words: true });
  });

  // A word joined across a paragraph break is not read back as joined: a
  // paragraph's end is not a line's end (`a+ ¶ b`). A word cannot divide there;
  // the stream allows it.
  it.fails('a join across a paragraph break is kept', () => {
    property(true).check({ stream: spec('a+ ¶ b'), words: true });
  });

  // Two tokens joined with nothing between them (what `split` with `join`
  // makes): in the plain text form they run together as one token; written as
  // words they stay two, but the start of a segment on the second is read back
  // on the first (`a+ b@s1`: start at item 0, not 1).
  it.fails('two directly joined tokens stay two tokens in the plain text form', () => {
    property(false).check({ stream: spec('a+ b'), words: false });
  });
  it('the start of a segment on the second of two joined tokens stays there', () => {
    property(true).check({ stream: spec('a+ b@s1'), words: true });
  });

  // The attested separator before a token (`sep`) is data of the transcript
  // (specification: `sep`) and the TEI does not write it, so it does not come back.
  it.fails('the separator before a token comes back', () => {
    const stream: Stream = {
      items: [
        { kind: 'token', id: 'a', form: 'ab' },
        { kind: 'token', id: 'b', form: 'cd', sep: 'interpunct' },
      ],
    };
    const { result } = roundTrip({ stream, words: true });
    expect(result.stream.items.map((i) => (isToken(i) ? i.sep : undefined))).toStrictEqual([
      undefined,
      'interpunct',
    ]);
  });
});

void RUNS;
