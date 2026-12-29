/**
 * Unassigned words (`Token.unassigned`): words a witness has beside its text,
 * such as the names of speakers. What reads a text reads it as if they were
 * not there, and nothing around them changes for their sake.
 */
import { describe, expect, it } from 'vitest';
import { collatePassages } from '../collate/passage.ts';
import { copyFromTranscript } from '../edition/copy.ts';
import { deriveEdition, deriveTranscription } from '../edition/derive.ts';
import { diffStreams } from '../history/diff.ts';
import { toLeidenPlus } from '../import/leidenplus-write.ts';
import { sequentialIds } from '../ids.ts';
import { exportTranscriptionTei } from '../tei/export.ts';
import { importTei } from '../tei/import.ts';
import { picture, randomStream, runProperty, withUnassigned } from '../testing/random.ts';
import {
  isBreak,
  isToken,
  isUnassigned,
  type Id,
  type Item,
  type SegmentStart,
  type Stream,
  type Token,
} from './items.ts';
import { conformPages, moveRun, moveToPage } from './move.ts';
import { applyOp, applyOps } from './ops.ts';
import { toText } from './text.ts';
import {
  runsOfSegment,
  segmentIds,
  segmentsJoined,
  segmentUnits,
  startPlace,
  units,
  type Unit,
} from './words.ts';

/**
 * A text from a picture: `°λυ` an unassigned word, `|6` begins segment 6 with
 * the next word, `/` and `//p` a line and a page break, `ab-` a word joined to
 * the next, `[..]` a gap and `°[..]` one in unassigned words.
 */
function textOf(picture: string): Stream {
  let n = 0;
  const items: Item[] = [];
  let segment: SegmentStart | undefined;
  for (const part of picture.split(' ')) {
    const id = `t${++n}`;
    const start = segment ? { segment } : {};
    if (part.startsWith('|')) {
      const [segmentId, run] = part.slice(1).split('.');
      segment = { segmentId: segmentId!, ...(run ? { part: Number(run) } : {}) };
      continue;
    }
    if (part === '/') items.push({ kind: 'break', id, type: 'line' });
    else if (part.startsWith('//'))
      items.push({ kind: 'break', id, type: 'page', pageId: part.slice(2) });
    else {
      const outside = part.startsWith('°') ? { unassigned: true } : {};
      const form = part.replace('°', '');
      if (form === '[..]') items.push({ kind: 'object', id, type: 'gap', ...outside, ...start });
      else {
        const join = form.endsWith('-') ? { joinNext: true } : {};
        const token: Token = { kind: 'token', id, form: form.replace(/-$/u, ''), ...join };
        items.push({ ...token, ...outside, ...start });
      }
      segment = undefined;
    }
  }
  return { items };
}

/** The text without its unassigned words, their starts given to what follows them. */
function without(stream: Stream): Stream {
  const items: Item[] = [];
  let carried: SegmentStart | undefined;
  for (const item of stream.items) {
    if (isBreak(item)) {
      items.push(item);
      continue;
    }
    if (item.segment) carried = item.segment;
    if (isUnassigned(item)) continue;
    items.push(carried ? { ...item, segment: carried } : item);
    carried = undefined;
  }
  return { items };
}

const read = (stream: Stream, segmentId: Id) =>
  segmentUnits(stream, segmentId).map((u) => (u.gap ? '[..]' : u.text));

describe('an unassigned word', () => {
  it('is not read, wherever it stands', () => {
    // In the middle of its verse, first in it with the start, at its end, and several in a row.
    expect(read(textOf('|6 χαιρε °κα τι'), '6')).toEqual(['χαιρε', 'τι']);
    expect(read(textOf('|5 alpha / |6 °λυ χαιρε τι'), '6')).toEqual(['χαιρε', 'τι']);
    expect(read(textOf('|6 χαιρε τι °λυ / |7 beta'), '6')).toEqual(['χαιρε', 'τι']);
    expect(read(textOf('|6 °λυ °κα χαιρε °λυ °κα'), '6')).toEqual(['χαιρε']);
    // At the end of a page and of the text, and at the beginning of a page the verse goes on over.
    expect(read(textOf('//p |6 χαιρε °λυ //q °κα τι °λυ'), '6')).toEqual(['χαιρε', 'τι']);
  });

  it('is not read when a line or a page divides it, and a word of the text is when one of its parts is not', () => {
    expect(read(textOf('|6 χαιρε °λυ- / °σις τι'), '6')).toEqual(['χαιρε', 'τι']);
    expect(read(textOf('//p |6 χαιρε °λυ- //q °σις τι'), '6')).toEqual(['χαιρε', 'τι']);
    expect(read(textOf('|6 °λυ- / σις τι'), '6')).toEqual(['λυσις', 'τι']);
    const divided = textOf('|6 χαιρε °λυ- / |7 °σις τι');
    expect(segmentsJoined(divided).size).toBe(0);
    expect(read(divided, '7')).toEqual(['τι']);
  });

  it('is no loss of the text when letters of it are lost, nor is a gap that is unassigned with it', () => {
    const broken = textOf('|6 χαιρε °λυ τι');
    (broken.items[1] as Token).marks = [{ kind: 'gap', from: 2, to: 2, attrs: { quantity: 1 } }];
    expect(read(broken, '6')).toEqual(['χαιρε', 'τι']);
    expect(read(textOf('|6 χαιρε °λυ °[..] τι'), '6')).toEqual(['χαιρε', 'τι']);
    expect(read(textOf('|6 χαιρε °λυ [..] τι'), '6')).toEqual(['χαιρε', '[..]', 'τι']);
  });

  it('does not divide the words a variant of the witness is noted on, nor stand among them', () => {
    const stream = textOf('|6 χαιρε °λυ τι ω');
    const variant = { kind: 'variant', attrs: { group: 'g', reading: 'χαιρετε', place: 'margin' } };
    for (const k of [0, 1, 2]) (stream.items[k] as Token).marks = [variant];
    const texts = (s: Stream) => units(s, 0, s.items.length, 'variant').map((u) => u.text);
    expect(texts(stream)).toEqual(['χαιρετε', 'ω']);
    const first = textOf('|6 °λυ χαιρε ω');
    for (const k of [0, 1]) (first.items[k] as Token).marks = [variant];
    expect(texts(first)).toEqual(['χαιρετε', 'ω']);
  });

  it('gives a segment no text by itself', () => {
    const stream = textOf('|5 alpha / |6 °λυ / |7 beta');
    expect(segmentIds(stream)).toEqual(['5', '7']);
    expect(runsOfSegment(stream, '6')).toEqual([]);
    expect(segmentIds(textOf('|6 °λυ χαιρε'))).toEqual(['6']);
  });

  it('is unassigned in both halves when it is split, and joined to another only when both are', () => {
    const split = applyOp(textOf('°λυσις'), {
      t: 'split',
      id: 't1',
      at: 2,
      newId: 'n',
      join: true,
    });
    expect(split.stream.items.every(isUnassigned)).toBe(true);
    const join = (picture: string) =>
      applyOp(textOf(picture), { t: 'join', id: 't1' }).stream.items;
    expect(join('°λυ °σις')).toMatchObject([{ form: 'λυσις', unassigned: true }]);
    expect(join('°λυ σις').map(isUnassigned)).toEqual([false]);
    expect(join('λυ °σις').map(isUnassigned)).toEqual([false]);
  });

  it('is left behind by a copy into an edition, and its segment arrives in one piece', () => {
    const witness = textOf('|5 alpha °λυ / |6 °κα χαιρε °λυ τι °[..] °κα / °λυ / |7 beta °λυ');
    const edition = deriveEdition(witness, 'T', { ids: sequentialIds('e') });
    expect(toText(edition)).toBe('alpha\nχαιρε τι\nbeta');
    const starts = edition.items.flatMap((i) => (!isBreak(i) && i.segment ? [i.segment] : []));
    expect(starts).toEqual([{ segmentId: '5' }, { segmentId: '6' }, { segmentId: '7' }]);
    // The same into an edition that has the segments' neighbours already.
    const has = deriveEdition(textOf('|5 alpha / |7 beta'), 'T', { ids: sequentialIds('h') });
    const ids = { ids: sequentialIds('c') };
    const copy = copyFromTranscript(has, witness, 'T', new Set(['6']), ['5', '6', '7'], ids);
    expect(copy.copied).toEqual(['6']);
    let stream = has;
    for (const op of copy.ops) stream = applyOp(stream, op).stream;
    expect(toText(stream)).toBe('alpha\nχαιρε τι\nbeta');
  });

  it('leaves behind the speakers an old transcript has as objects, and brings its headings', () => {
    const witness = textOf('|5 alpha');
    const object = (id: string, type: string, text: string): Item => ({
      kind: 'object',
      id,
      type: 'paratext',
      attrs: { type },
      text,
    });
    witness.items.unshift(object('h', 'head', 'Title'), object('s', 'speaker', 'λυ'));
    expect(toText(deriveEdition(witness, 'T'))).toBe('Title alpha');
  });

  it('stays unassigned in a transcript made from the transcript', () => {
    const copy = deriveTranscription(textOf('|6 °λυ χαιρε'), { ids: sequentialIds('n') });
    expect(copy.items).toMatchObject([
      { id: 'n1', form: 'λυ', unassigned: true, segment: { segmentId: '6' } },
      { id: 'n2', form: 'χαιρε' },
    ]);
  });

  it('is a word of the transcript in plain text and in Leiden+', () => {
    const stream = textOf('|6 °λυ χαιρε °κα τι');
    expect(toText(stream)).toBe('λυ χαιρε κα τι');
    expect(toLeidenPlus(stream)).toBe(
      toLeidenPlus({
        items: stream.items.map((item) => {
          const { unassigned: _unassigned, ...rest } = item as Token;
          return rest;
        }),
      }),
    );
  });

  it('is a change of the word when it is made so', () => {
    const before = textOf('|6 λυ χαιρε');
    const op = { t: 'set', id: before.items[0]!.id, fields: { unassigned: true } } as const;
    const after = applyOp(before, op);
    expect(diffStreams(before, after.stream).changes).toMatchObject([
      { kind: 'changed', fields: ['unassigned'] },
    ]);
    expect(applyOp(after.stream, after.reverse[0]!).stream).toEqual(before);
  });
});

describe('where a segment begins beside unassigned words', () => {
  const place = (picture: string, form: string) => {
    const stream = textOf(picture);
    const index = stream.items.findIndex((i) => isToken(i) && i.form === form);
    return (stream.items[startPlace(stream, index)] as Token).form;
  };

  it('is with the line, where only they stand before its first word', () => {
    expect(place('alpha / °λυ °κα χαιρε τι', 'χαιρε')).toBe('λυ');
    expect(place('°λυ χαιρε τι', 'χαιρε')).toBe('λυ');
    expect(place('alpha °λυ χαιρε', 'χαιρε')).toBe('χαιρε');
    expect(place('alpha / °λυ χαιρε τι', 'τι')).toBe('τι');
    expect(place('alpha / °λυ / χαιρε', 'χαιρε')).toBe('χαιρε');
  });

  it('is where the start stands already', () => {
    expect(place('alpha °κα |6 °λυ / χαιρε', 'χαιρε')).toBe('λυ');
    expect(place('alpha / °λυ |6 χαιρε', 'χαιρε')).toBe('χαιρε');
  });

  it('is at the next word of the text, asked of an unassigned one', () => {
    expect(place('alpha °λυ χαιρε', 'λυ')).toBe('χαιρε');
    expect(place('alpha / °λυ χαιρε', 'λυ')).toBe('λυ');
    expect(place('alpha °λυ', 'λυ')).toBe('λυ');
  });
});

describe('moving unassigned words', () => {
  const told = (stream: Stream) =>
    stream.items
      .map((item) => {
        if (isBreak(item)) return item.type === 'page' ? `//${item.pageId}` : '/';
        const start = item.segment
          ? `|${item.segment.segmentId}${item.segment.part ? `.${item.segment.part}` : ''} `
          : '';
        return `${start}${item.unassigned ? '°' : ''}${isToken(item) ? item.form : item.type}`;
      })
      .join(' ');
  const idOf = (stream: Stream, form: string) =>
    stream.items.find((i) => isToken(i) && i.form === form)!.id;

  it('to another page makes no boundary of a segment, there or here', () => {
    const stream = textOf('//p |5 alpha °λυ beta //q |6 °κα gamma');
    const pages = { pageOrder: ['p', 'q'], ids: sequentialIds('n') };
    const there = applyOps(stream, moveToPage(stream, [idOf(stream, 'λυ')], 'q', pages)).stream;
    expect(told(there)).toBe('//p |5 alpha beta //q |6 °κα gamma / °λυ');
    // The first of a verse leaves the beginning of the verse to the next word.
    const back = applyOps(stream, moveToPage(stream, [idOf(stream, 'κα')], 'p', pages)).stream;
    expect(told(back)).toBe('//p |5 alpha °λυ beta / °κα //q |6 gamma');
  });

  it('with the words around them takes those of the text to their segment, and nothing more', () => {
    const stream = textOf('|5 alpha / |6 °λυ gamma delta / |7 epsilon');
    const run = ['λυ', 'gamma'].map((form) => idOf(stream, form));
    const moved = applyOps(stream, moveRun(stream, run, idOf(stream, 'epsilon'))).stream;
    expect(told(moved)).toBe('|5 alpha / |6.2 delta / |7 epsilon |6.1 °λυ gamma');
  });

  it('when a page is taken away keeps them as they are', () => {
    const stream = textOf('|5 alpha //p |6 °λυ beta //q gamma °κα |7 delta');
    const conformed = applyOps(stream, conformPages(stream, ['q'], sequentialIds('n'))).stream;
    expect(told(conformed)).toBe('|5 alpha / |6 °λυ beta //q gamma °κα |7 delta');
  });
});

describe('a text with unassigned words (random)', () => {
  const generate = (joins: boolean) => (rng: Parameters<typeof withUnassigned>[0], size: number) =>
    withUnassigned(rng, randomStream(rng, { size, joins, marks: ['del', 'add', 'variant'] }));

  it('is read as the text without them', () => {
    for (const state of ['corrected', 'original', 'variant'] as const)
      runProperty(`units: unassigned words passed over (${state})`, {
        generate: generate(false),
        show: picture,
        check(stream) {
          // A gap by its id: it may carry the start here that a word before it carries there.
          const told = (list: Unit[]) => list.map((u) => (u.gap ? u.gap.id : u));
          const read = (s: Stream) => told(units(s, 0, s.items.length, state));
          const plain = without(stream);
          expect(read(stream)).toEqual(read(plain));
          expect(segmentIds(stream)).toEqual(segmentIds(plain));
          for (const id of segmentIds(plain))
            expect(told(segmentUnits(stream, id, state))).toEqual(
              told(segmentUnits(plain, id, state)),
            );
        },
      });
  });

  it('is copied as the text without them', () => {
    runProperty('deriveEdition: unassigned words left behind', {
      generate: generate(false),
      show: picture,
      check(stream) {
        const copy = (s: Stream) =>
          deriveEdition(s, 'T').items.map((item) => ({ ...item, id: '' }));
        expect(copy(stream)).toEqual(copy(without(stream)));
      },
    });
  });
});

describe('collation', () => {
  const edition = textOf('|5 αλφα βητα / |6 χαιρε ω καλονικη / |7 τι δε / |8 γαμμα δελτα');
  const text = (id: string, stream: Stream) => ({ id, siglum: id, stream });
  const sites = (witness: string) =>
    collatePassages(text('ed', edition), [
      text('R', textOf('|5 αλφα βητα / |6 χαιρε ω καλονικη / |7 τι δε / |8 γαμμα δελτα')),
      text('V', textOf(witness)),
    ]).passages.flatMap((p) => p.collation.sites.length);

  it('has no variant for the names of speakers, wherever they stand', () => {
    const names =
      '|5 αλφα βητα °κα / |6 °λυ χαιρε °κα ω καλονικη °λυ- / °σι / °κα |7 τι °λυ δε / |8 γαμμα δελτα °λυ';
    expect(sites(names)).toEqual([0, 0, 0, 0]);
    // The same names assigned with the text are variants.
    expect(sites(names.replaceAll('°', '')).some((n) => n > 0)).toBe(true);
  });

  it('takes a witness that has only a name of the last segment for one that ends before it', () => {
    expect(sites('|5 αλφα βητα / |6 χαιρε ω καλονικη / |7 τι δε / |8 °λυ')).toEqual([0, 0, 0, 0]);
  });
});

describe('the TEI of unassigned words', () => {
  const tei = (stream: Stream) => {
    const segmentLabels = { '5': '5', '6': '6', '7': '7' };
    const xml = exportTranscriptionTei({ stream, title: 'T', segmentLabels });
    return /<ab>([\s\S]*)<\/ab>/u.exec(xml)![1]!.replace(/\n */gu, '');
  };

  it('puts them after an unnumbered milestone, and names the segment again where it goes on', () => {
    expect(tei(textOf('|5 αλφα / |6 °λυ χαιρε °κα τι °λυ'))).toBe(
      '<milestone unit="segment" n="5"/>αλφα<lb/>' +
        '<milestone unit="unnumbered"/>λυ <milestone unit="segment" n="6"/>χαιρε ' +
        '<milestone unit="unnumbered"/>κα <milestone unit="segment" n="6"/>τι ' +
        '<milestone unit="unnumbered"/>λυ',
    );
  });

  it('tells them from text that is not yet assigned', () => {
    const stream = textOf('|5 αλφα βητα °λυ γαμμα');
    (stream.items[1] as Token).segment = { segmentId: null };
    const xml = tei(stream);
    expect(xml).toBe(
      '<milestone unit="segment" n="5"/>αλφα <milestone unit="unnumbered" type="unassigned"/>βητα ' +
        '<milestone unit="unnumbered"/>λυ <milestone unit="unnumbered" type="unassigned"/>γαμμα',
    );
    const back = importTei(`<ab>${xml}</ab>`).stream.items as Token[];
    expect(back.map((t) => [t.unassigned === true, t.segment])).toEqual([
      [false, undefined],
      [false, { segmentId: null }],
      [true, undefined],
      [false, undefined],
    ]);
  });

  it('keeps a segment that has nothing else, and a word a line divides', () => {
    expect(tei(textOf('|5 αλφα / |6 °λυ- / °σις / |7 βητα'))).toBe(
      '<milestone unit="segment" n="5"/>αλφα<lb/>' +
        '<milestone unit="segment" n="6"/><milestone unit="unnumbered"/>λυ<lb break="no"/>σις<lb/>' +
        '<milestone unit="segment" n="7"/>βητα',
    );
  });

  it('reads the numbering of a file from elsewhere: an l or a div ends them too', () => {
    const { stream, segmentStarts } = importTei(
      `<div subtype="book" n="1"><l n="6">χαιρε <milestone unit="unnumbered"/>λυ
        <milestone unit="line" n="6"/>τι</l><milestone unit="unnumbered"/><l>titulus</l><l n="7">βητα</l></div>`,
    );
    const words = stream.items.filter(isToken);
    expect(words.filter(isUnassigned).map((t) => t.form)).toEqual(['λυ', 'titulus']);
    expect(
      segmentStarts.map((s) => [(stream.items[s.itemIndex] as Token).form, s.parts.at(-1)!.n]),
    ).toEqual([
      ['χαιρε', '6'],
      ['βητα', '7'],
    ]);
  });

  it('reads the names of speakers as unassigned words in the transcript of a witness, and leaves them out of a text to start from', () => {
    const xml = `<body><sp><speaker>Λ<unclear>υ</unclear></speaker><l n="6">χαῖρʼ ὦ</l></sp>
      <ab><label type="speaker">Κα</label> τί</ab></body>`;
    const { stream, segmentStarts } = importTei(xml);
    const words = stream.items.filter(isToken);
    expect(words.map((t) => [t.form, t.unassigned === true])).toEqual([
      ['Λυ', true],
      ['χαῖρʼ', false],
      ['ὦ', false],
      ['Κα', true],
      ['τί', false],
    ]);
    expect(words[0]!.marks).toEqual([{ kind: 'unclear', from: 1, to: 2 }]);
    expect((stream.items[segmentStarts[0]!.itemIndex] as Token).form).toBe('χαῖρʼ');
    const start = importTei(xml, { as: 'text' }).stream.items.filter(isToken);
    expect(start.map((t) => t.form)).toEqual(['χαῖρʼ', 'ὦ', 'τί']);
  });
});
