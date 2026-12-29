import { describe, expect, it } from 'vitest';
import {
  applyOps,
  fromText,
  isToken,
  isUnassigned,
  sequentialIds,
  toText,
  type Obj,
  type Stream,
  type Token,
} from '@varians/core';
import { lineStarts, numberingOps, selectedLines } from './numbering.ts';
import {
  allUnassigned,
  cutApart,
  stillOut,
  takenOut,
  unassignOps,
  wholeWords,
  writtenAlike,
} from './unassigned.ts';

/** The words of a text on lines, those after `°` unassigned, `-` joining a word to the next. */
function page(text: string): Stream {
  const stream = fromText(text, { ids: sequentialIds() });
  for (const item of stream.items) {
    if (!isToken(item)) continue;
    if (item.form.startsWith('°')) item.unassigned = true;
    if (item.form.endsWith('-')) item.joinNext = true;
    item.form = item.form.replace(/^°|-$/gu, '');
  }
  return stream;
}

const idsOf = (stream: Stream, ...forms: string[]) =>
  stream.items.flatMap((i) => (isToken(i) && forms.includes(i.form) ? [i.id] : []));
const unassigned = (stream: Stream) =>
  stream.items.filter((i): i is Token => isToken(i) && isUnassigned(i)).map((i) => i.form);

describe('unassigning words', () => {
  it('takes every part of a divided word, over the end of a line or a page', () => {
    const stream = page('χαιρε λυ-\nσις τι');
    expect(wholeWords(stream, idsOf(stream, 'λυ'))).toEqual(idsOf(stream, 'λυ', 'σις'));
    expect(wholeWords(stream, idsOf(stream, 'σις'))).toEqual(idsOf(stream, 'λυ', 'σις'));
    stream.items[2] = { kind: 'break', id: 't3', type: 'page', pageId: 'p' };
    expect(wholeWords(stream, idsOf(stream, 'λυ'))).toEqual(idsOf(stream, 'λυ', 'σις'));
  });

  it('is undone by assigning them again: the same words, in the same segments', () => {
    const stream = page('λυ χαιρε κα τι');
    (stream.items[0] as Token).segment = { segmentId: 's6' };
    const gap: Obj = { kind: 'object', id: 'g', type: 'gap' };
    stream.items.splice(3, 0, gap);
    const ids = wholeWords(stream, [...idsOf(stream, 'λυ', 'κα'), 'g']);
    expect(allUnassigned(stream, ids)).toBe(false);
    const there = applyOps(stream, unassignOps(stream, ids, true)).stream;
    expect(allUnassigned(there, ids)).toBe(true);
    expect(there.items.filter(isUnassigned).map((i) => i.id)).toEqual(ids);
    expect(applyOps(there, unassignOps(there, ids, false)).stream).toEqual(stream);
    // Some of them unassigned already: the others follow.
    expect(unassignOps(there, [...ids, ...idsOf(there, 'τι')], true)).toHaveLength(1);
    expect(allUnassigned(stream, [])).toBe(false);
  });
});

describe('segments that unassigning leaves without words', () => {
  /** Three verses, with a name in the first and in the second that is unassigned already. */
  const verses = () => {
    const stream = page('°κα χαιρε φιλη\nτι °λυ δε\nνυν');
    ['κα', 'τι', 'νυν'].forEach((form, k) => {
      const token = stream.items.find((i) => isToken(i) && i.form === form) as Token;
      token.segment = { segmentId: `s${k + 1}` };
    });
    return stream;
  };
  const act = (stream: Stream, ids: string[]) => {
    const ops = unassignOps(stream, ids, true);
    const after = applyOps(stream, ops).stream;
    return {
      after,
      out: takenOut(
        stream,
        after,
        ops.flatMap((op) => (op.t === 'set' ? [op.id] : [])),
      ),
    };
  };

  it('are counted with the words the act changed, and undone without what was unassigned before', () => {
    const stream = verses();
    const all = stream.items.filter(isToken).map((t) => t.id);
    const { after, out } = act(stream, all);
    expect(out?.segmentIds).toEqual(['s1', 's2', 's3']);
    expect(stillOut(after, out!)).toEqual({ words: 5, segments: 3 });
    expect(applyOps(after, unassignOps(after, out!.ids, false)).stream).toEqual(stream);
  });

  it('are not told of where each segment keeps a word, nor for one word alone', () => {
    const stream = verses();
    expect(act(stream, idsOf(stream, 'χαιρε', 'δε')).out).toBeNull();
    expect(act(stream, idsOf(stream, 'νυν')).out).toBeNull();
  });

  it('are no longer told of once they have words again, by whatever way', () => {
    const stream = verses();
    const { after, out } = act(stream, idsOf(stream, 'χαιρε', 'φιλη', 'νυν'));
    expect(stillOut(after, out!)).toEqual({ words: 3, segments: 2 });
    const one = applyOps(after, unassignOps(after, idsOf(after, 'φιλη'), false)).stream;
    expect(stillOut(one, out!)).toEqual({ words: 2, segments: 1 });
    const both = applyOps(one, unassignOps(one, idsOf(one, 'νυν'), false)).stream;
    expect(stillOut(both, out!)).toBeNull();
  });
});

describe('unassigned words that were cut', () => {
  const told = (stream: Stream) =>
    stream.items
      .map((i) => (isToken(i) ? `${i.segment ? `|${i.segment.segmentId} ` : ''}${i.form}` : '/'))
      .join(' ');
  /** The first word of a line carries the beginning of its verse for the next. */
  const verses = () => {
    const stream = page('°λυ χαιρε\n°κα τι');
    const items = stream.items as Token[];
    items[0]!.segment = { segmentId: '6' };
    items[3]!.segment = { segmentId: '7' };
    return stream;
  };

  it('leave the beginning of a verse to the word that stays', () => {
    const [name] = verses().items;
    expect(cutApart([name!])).toMatchObject([{ form: 'λυ', unassigned: true }]);
    expect(cutApart([name!])[0]).not.toHaveProperty('segment');
  });

  it('bring it with the word they carry it for', () => {
    const stream = verses();
    expect(told({ items: cutApart(stream.items) })).toBe('|6 λυ χαιρε / |7 κα τι');
    expect(told({ items: cutApart(stream.items.slice(0, 4)) })).toBe('|6 λυ χαιρε / κα');
  });
});

describe('the words written alike', () => {
  /** Staging, then page p; 5 begins with the second line and 6 with the first word of the text on p. */
  function text(): Stream {
    const stream = page('λυ\nα °λυ β λυ:\n°λυ χαιρε λυσις Λυ λύ\nλυ-\nσις λυ');
    const items = stream.items as Token[];
    const at = (form: string) => items.find((i) => i.form === form)!;
    at('α').segment = { segmentId: 's5' };
    at('χαιρε').segment = { segmentId: 's6' };
    const second = stream.items.filter((i) => i.kind === 'break')[1]!;
    stream.items[stream.items.indexOf(second)] = {
      kind: 'break',
      id: second.id,
      type: 'page',
      pageId: 'p',
    };
    return stream;
  }
  const told = (places: ReturnType<typeof writtenAlike>) =>
    places.map((x) => [x.view, x.line, x.segmentId, `${x.before}|${x.word}|${x.after}`]);

  it('are those of the same letters, accents and capitals, whatever punctuation they have', () => {
    expect(told(writtenAlike(text(), 'λυ', true))).toEqual([
      ['unplaced', 1, null, '|λυ|'],
      ['unplaced', 2, 's5', 'α λυ β|λυ:|'],
      ['p', 3, 's6', 'σις|λυ|'],
    ]);
  });

  it('are the unassigned ones, when they are to be assigned again, and never the word itself', () => {
    const stream = text();
    expect(told(writtenAlike(stream, 'λυ', false))).toEqual([
      ['unplaced', 2, 's5', 'α|λυ|β λυ:'],
      // Before the first word of a verse, the number of its line is that verse's.
      ['p', 1, 's6', '|λυ|χαιρε λυσις Λυ λύ'],
    ]);
    const [first] = writtenAlike(stream, 'λυ', false);
    expect(writtenAlike(stream, 'λυ', false, first!.tokenIds)).toHaveLength(1);
  });

  it('are divided words too, each in the line it begins on', () => {
    expect(told(writtenAlike(text(), 'λυσις', true))).toEqual([
      ['p', 1, 's6', 'λυ χαιρε|λυσις|Λυ λύ'],
      ['p', 2, 's6', '|λυσις|λυ'],
    ]);
  });
});

describe('numbering lines with unassigned words', () => {
  const text = '°λυ χαιρε τι\n°κα\nω °λυ δε\n°λυ-\n°σις αλλα\n°κα °λυ';

  it('leaves them out: a line of nothing else has no number, and one that begins with them has its own', () => {
    const stream = page(text);
    const starts = lineStarts(stream, stream.items[0]!.id);
    // Where they stand first on a line they carry its beginning.
    expect(starts).toEqual([
      ...idsOf(stream, 'λυ').slice(0, 1),
      ...idsOf(stream, 'ω'),
      ...idsOf(stream, 'σις'),
    ]);
    const numbered = applyOps(stream, numberingOps(starts, ['s1', 's2', 's3'])).stream;
    expect(unassigned(numbered)).toEqual(unassigned(stream));
    expect(toText(numbered)).toBe(toText(stream));
  });

  it('gives a line its number again where it has one', () => {
    const stream = page('°λυ χαιρε\n°κα τι');
    (stream.items[1] as Token).segment = { segmentId: 'old' };
    const first = idsOf(stream, 'χαιρε')[0]!;
    expect(lineStarts(stream, stream.items[0]!.id)[0]).toBe(first);
    const again = applyOps(stream, numberingOps([first], ['new'])).stream;
    expect(
      again.items.flatMap((i) => (isToken(i) && i.segment ? [i.segment.segmentId] : [])),
    ).toEqual(['new']);
  });

  it('goes by the lines a selection touches', () => {
    const stream = page(text);
    expect(selectedLines(stream, idsOf(stream, 'τι', 'κα', 'ω'))).toHaveLength(3);
    expect(selectedLines(stream, idsOf(stream, 'χαιρε', 'ω').slice(0, 2))).toEqual([
      idsOf(stream, 'λυ')[0],
      idsOf(stream, 'ω')[0],
    ]);
  });
});
