import { describe, expect, it } from 'vitest';
import { sequentialIds } from '../ids.ts';
import { correctionPairs } from '../stream/correction.ts';
import {
  isBreak,
  isToken,
  type Item,
  type Mark,
  type Stream,
  type Token,
} from '../stream/items.ts';
import { importLeidenPlus } from '../import/leidenplus.ts';
import { toLeidenPlus } from '../import/leidenplus-write.ts';
import { words } from '../stream/words.ts';
import { exportTranscriptionTei } from './export.ts';
import { richPages, richSegmentLabels, richStream, richZones, variantStream } from './fixtures.ts';
import { importTei } from './import.ts';

const original: Stream = richStream();
const pages = richPages;
const zones = richZones;
const segmentLabels = richSegmentLabels;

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
      if (item.lang !== undefined) out.lang = item.lang;
      if (item.norm !== undefined) out.norm = item.norm;
      if (item.joinNext) out.joinNext = true;
      const marks = sortedMarks(item.marks);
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
    return out;
  });
}

function segmentLabelsAt(stream: Stream, labels: Record<string, string>): [number, string][] {
  const out: [number, string][] = [];
  stream.items.forEach((item, index) => {
    const segmentId = item.kind === 'break' ? undefined : item.segment?.segmentId;
    const label = segmentId === null || segmentId === undefined ? undefined : labels[segmentId];
    if (label !== undefined) out.push([index, label]);
  });
  return out;
}

describe('TEI round trip', () => {
  it('exports with words and reads back the same tokens, marks, read forms, joins, breaks, objects, pages and segment labels', () => {
    const xml = exportTranscriptionTei({
      stream: original,
      title: 'Iliad',
      pages,
      zones,
      segmentLabels,
      words: true,
      regularizations: true,
    });
    const result = importTei(xml, { ids: sequentialIds(), as: 'verbatim' });
    expect(result.warnings).toEqual([]);
    expect(essence(result.stream.items)).toEqual(essence(original.items));
    expect(result.stream.items.map((i) => i.id)).not.toEqual(original.items.map((i) => i.id));
    expect(result.pages).toEqual([
      { label: '12r', facs: '#p-p1', imageUrl: 'https://images.example/12r.jpg', itemIndex: 0 },
    ]);
    expect(result.segmentStarts.map((s) => [s.itemIndex, s.parts] as const)).toEqual(
      segmentLabelsAt(original, segmentLabels).map(([index, label]) => [
        index,
        [{ unit: 'segment', n: label }],
      ]),
    );
    expect(result.header).toEqual({ title: 'Iliad', language: 'grc' });
  });

  it('exports as plain text and reads back the same words', () => {
    const xml = exportTranscriptionTei({
      stream: original,
      title: 'Iliad',
      pages,
      segmentLabels,
      regularizations: true,
    });
    const result = importTei(xml, { ids: sequentialIds(), as: 'verbatim' });
    expect(result.warnings).toEqual([]);
    expect(essence(result.stream.items)).toEqual(essence(original.items));
  });

  it('survives a second trip unchanged', () => {
    const once = importTei(
      exportTranscriptionTei({
        stream: original,
        title: 'T',
        pages,
        words: true,
        regularizations: true,
      }),
      { ids: sequentialIds(), as: 'verbatim' },
    );
    const twice = importTei(
      exportTranscriptionTei({
        stream: once.stream,
        title: 'T',
        words: true,
        regularizations: true,
      }),
      { ids: sequentialIds(), as: 'verbatim' },
    );
    expect(essence(twice.stream.items)).toEqual(essence(once.stream.items));
  });
});

describe('TEI round trip of variants noted in the carrier', () => {
  const stream: Stream = variantStream();

  /** Group ids are made anew on import: compare them by order of first appearance. */
  function renumbered(items: Item[]): unknown[] {
    const groups = new Map<string, string>();
    return essence(items).map((entry) => {
      const marks = (entry as { marks?: Mark[] }).marks;
      if (!marks) return entry;
      return {
        ...(entry as object),
        marks: marks.map((m) => {
          if (m.kind !== 'variant') return m;
          const group = String(m.attrs?.group);
          if (!groups.has(group)) groups.set(group, `g${groups.size + 1}`);
          return { ...m, attrs: { ...m.attrs, group: groups.get(group) } };
        }),
      };
    });
  }

  it('writes a variant as app, lem and rdg around its words', () => {
    const xml = exportTranscriptionTei({ stream, title: 'T' });
    expect(xml).toContain(
      'μῆνιν <app><lem>ἄειδε <unclear>θεὰ</unclear>\n      <lb/>Πηληϊάδεω</lem><rdg type="margin" hand="#m2">ἔννεπε μοι</rdg></app>' +
        ' <app><lem>Ἀχιλῆος</lem><rdg type="interlinear"></rdg></app> <app><lem>οὐλομένην</lem><rdg type="other">οὐλομένη</rdg></app>',
    );
    expect(xml).not.toContain('<variant');
  });

  it('reads the same variants back, with words and as plain text', () => {
    for (const words of [true, false]) {
      const xml = exportTranscriptionTei({ stream, title: 'T', words });
      const result = importTei(xml, { ids: sequentialIds(), as: 'verbatim' });
      expect(result.warnings).toEqual([]);
      expect(renumbered(result.stream.items)).toEqual(renumbered(stream.items));
    }
  });
});

describe('TEI round trip of paratext', () => {
  it('writes paratext that TEI allows in no line as a typed label, and reads every kind back with its subtype', () => {
    const ids = sequentialIds('x');
    const kinds = [
      'head',
      'speaker',
      'stage',
      'label',
      'trailer',
      'fw',
      'byline',
      'dateline',
      'opener',
      'closer',
      'salute',
      'signed',
      'docAuthor',
      'docTitle',
      'argument',
      'epigraph',
    ];
    const items: Item[] = [];
    for (const type of kinds) {
      items.push({
        kind: 'object',
        id: ids(),
        type: 'paratext',
        attrs: { type },
        text: `the ${type}`,
      });
      items.push({ kind: 'break', id: ids(), type: 'line' });
    }
    items.push({
      kind: 'object',
      id: ids(),
      type: 'paratext',
      attrs: { type: 'head', subtype: 'chapter' },
      text: 'Α',
    });
    items.push({ kind: 'break', id: ids(), type: 'line' });
    items.push({
      kind: 'object',
      id: ids(),
      type: 'paratext',
      attrs: { type: 'label', subtype: 'number' },
      text: '3',
    });
    const xml = exportTranscriptionTei({ stream: { items }, title: 'T' });
    expect(xml).toContain('<label type="head">the head</label>');
    expect(xml).toContain('<label type="speaker">the speaker</label>');
    expect(xml).toContain('<stage>the stage</stage>');
    expect(xml).toContain('<fw>the fw</fw>');
    expect(xml).toContain('<label type="head" subtype="chapter">Α</label>');
    expect(xml).toContain('<label type="number">3</label>');
    expect(xml).not.toMatch(/<(head|speaker|trailer)\b/u);
    const result = importTei(xml, { ids: sequentialIds(), as: 'verbatim' });
    expect(result.warnings).toEqual([]);
    expect(essence(result.stream.items)).toEqual(essence(items));
  });
});

describe('TEI round trip of text on no page', () => {
  it('writes the text before the first page break before the first <pb/> and reads it back there', () => {
    const stream: Stream = {
      items: [
        { kind: 'token', id: 'u1', form: 'ἄνδρα' },
        { kind: 'token', id: 'u2', form: 'μοι' },
        { kind: 'break', id: 'pb1', type: 'page', pageId: 'p1' },
        { kind: 'token', id: 'a1', form: 'μῆνιν' },
        { kind: 'break', id: 'lb1', type: 'line' },
        { kind: 'token', id: 'a2', form: 'ἄειδε' },
        { kind: 'break', id: 'pb2', type: 'page', pageId: 'p2' },
        { kind: 'token', id: 'b1', form: 'θεὰ' },
      ],
    };
    const pagesHere = [
      { id: 'p1', label: '12r' },
      { id: 'p2', label: '12v' },
    ];
    const xml = exportTranscriptionTei({ stream, title: 'T', pages: pagesHere, words: true });
    expect(xml.indexOf('ἄνδρα')).toBeLessThan(xml.indexOf('<pb n="12r"'));
    const result = importTei(xml, { ids: sequentialIds(), as: 'verbatim' });
    expect(essence(result.stream.items)).toEqual(essence(stream.items));
    expect(result.pages.map((p) => [p.label, p.itemIndex])).toEqual([
      ['12r', 2],
      ['12v', 6],
    ]);
  });
});

describe('TEI round trip of a word corrected into another', () => {
  const token = (id: string, form: string, marks: Mark[] = []): Token => ({
    kind: 'token',
    id,
    form,
    ...(marks.length ? { marks } : {}),
  });
  const side = (kind: 'del' | 'add', attrs: Mark['attrs'] = { hand: 'h2', seq: 1 }): Mark[] => [
    { kind: 'subst' },
    { kind, attrs },
  ];
  const variant = (group: string): Mark => ({
    kind: 'variant',
    attrs: { group, reading: 'x', place: 'margin' },
  });
  const hands = [
    { id: 'h1', label: 'm1', main: true },
    { id: 'h2', label: 'm2' },
  ];
  const write = (items: Item[], words = false) => {
    const xml = exportTranscriptionTei({
      stream: { items },
      title: 'T',
      witness: { hands },
      words,
      segmentLabels: { s1: '1', s2: '2' },
    });
    return xml.slice(xml.indexOf('<ab>') + 4, xml.indexOf('</ab>'));
  };
  const read = (body: string) =>
    importTei(
      `<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><body><ab>${body}</ab></body></text></TEI>`,
      { ids: sequentialIds(), as: 'verbatim' },
    ).stream.items;

  it('is one <subst> around both, each with its hand and stage', () => {
    const items = [
      token('t1', 'πρὶν'),
      token('t2', 'ἐνθεῖν', side('del')),
      token('t3', 'ἐλθεῖν.', side('add')),
      token('t4', 'τί'),
    ];
    expect(write(items)).toBe(
      'πρὶν <subst><del hand="#hand-h2" seq="1">ἐνθεῖν</del> <add hand="#hand-h2" seq="1">ἐλθεῖν.</add></subst> τί',
    );
    expect(write(items, true)).toContain(
      '<subst><del hand="#hand-h2" seq="1"><w xml:id="w-t2">ἐνθεῖν</w></del> <add hand="#hand-h2" seq="1"><w xml:id="w-t3">ἐλθεῖν.</w></add></subst>',
    );
  });

  it('says where the word added stands, in place of another or by itself, and reads it back', () => {
    for (const place of ['inline', 'above', 'below', 'margin', 'overstrike', 'interlinear']) {
      const attrs = { place, hand: 'h2', seq: 1 };
      const items = [
        token('t1', 'ἐνθεῖν', side('del')),
        token('t2', 'ἐλθεῖν', side('add', attrs)),
        token('t3', 'δʼ', [{ kind: 'add', attrs }]),
      ];
      const added = `<add place="${place}" hand="#hand-h2" seq="1">`;
      const body = write(items);
      expect(body).toBe(
        `<subst><del hand="#hand-h2" seq="1">ἐνθεῖν</del> ${added}ἐλθεῖν</add></subst> ${added}δʼ</add>`,
      );
      const back = read(body).map((item) => (item as Token).marks);
      expect(back).toEqual(items.map((item) => item.marks));
      const inWords = read(write(items, true)).map((item) => (item as Token).marks);
      expect(inWords).toEqual(items.map((item) => item.marks));
    }
  });

  it('takes several words for one, a line break and the beginning of a segment within it', () => {
    const items: Item[] = [
      { ...token('t1', 'μὴ', side('del')), segment: { segmentId: 's1' } },
      { kind: 'break', id: 'b1', type: 'line' },
      token('t2', 'δὲ', side('del')),
      { ...token('t3', 'μήτε', side('add', {})), segment: { segmentId: 's2' } },
    ];
    const body = write(items);
    expect(body).toBe(
      '<subst><del hand="#hand-h2" seq="1"><milestone unit="segment" n="1"/>μὴ\n      <lb/>δὲ</del> <add><milestone unit="segment" n="2"/>μήτε</add></subst>',
    );
    expect(correctionPairs(read(body))).toEqual([{ from: 0, turn: 3, to: 4, first: 'del' }]);
  });

  it('comes out of a papyrus as it went in, the word added first', () => {
    for (const body of [
      'ὑπὲρ <subst><add place="inline">τοῦ</add> <del rend="corrected">της</del></subst> πατρός',
      'ὑπὲρ <subst><add place="inline">τοῦ πατρὸς</add> <del rend="corrected">της</del></subst>',
    ])
      expect(write(read(body))).toBe(body);
  });

  it('stands within a variant noted over it, or around one over a side of it', () => {
    const [del, add] = [side('del', {}), side('add', {})];
    const over = write([
      token('t1', 'ἐνθεῖν', [...del, variant('g')]),
      token('t2', 'ἐλθεῖν', [...add, variant('g')]),
    ]);
    expect(over).toBe(
      '<app><lem><subst><del>ἐνθεῖν</del> <add>ἐλθεῖν</add></subst></lem><rdg type="margin">x</rdg></app>',
    );
    const within = write([
      token('t1', 'ἐνθεῖν', del),
      token('t2', 'ἐλθεῖν', [...add, variant('g')]),
    ]);
    expect(within).toBe(
      '<subst><del>ἐνθεῖν</del> <add><app><lem>ἐλθεῖν</lem><rdg type="margin">x</rdg></app></add></subst>',
    );
    // A variant that begins outside and ends within would cross it: each word then says it for itself.
    const across = write([
      token('t0', 'πρὶν', [variant('g')]),
      token('t1', 'ἐνθεῖν', [...del, variant('g')]),
      token('t2', 'ἐλθεῖν', add),
    ]);
    expect(across).toContain('<subst><del>ἐνθεῖν</del></subst></lem>');
    for (const body of [over, within, across])
      expect(correctionPairs(read(body)), body).toHaveLength(1);
  });

  it('is a plain deletion where nothing is put in the place of what is deleted', () => {
    expect(write([token('t1', 'ἐνθεῖν', side('del', {})), token('t2', 'τί')])).toBe(
      '<del>ἐνθεῖν</del> τί',
    );
  });
});

describe('the read forms of a divided word', () => {
  it('come back for each part, also where that of one is as it is written', () => {
    const stream: Stream = {
      items: [
        { kind: 'token', id: 'a', lang: 'grc', form: 'ΦΙΛ', norm: 'φιλ', joinNext: true },
        { kind: 'break', id: 'b', type: 'line' },
        { kind: 'token', id: 'c', lang: 'grc', form: 'τάτη', norm: 'τάτη' },
      ],
    };
    const tei = exportTranscriptionTei({ title: 'x', stream, words: true, regularizations: true });
    expect(tei).toContain('<choice><orig>τάτη</orig><reg>τάτη</reg></choice>');
    const back = importTei(tei, { ids: sequentialIds() }).stream;
    expect(words(back).map((word) => word.norm)).toEqual(['φιλτάτη']);
    const leiden = importLeidenPlus(toLeidenPlus(stream), { ids: sequentialIds() }).stream;
    expect(words(leiden).map((word) => word.norm)).toEqual(['φιλτάτη']);
  });
});
