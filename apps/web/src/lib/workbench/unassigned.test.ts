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
import { allUnassigned, unassignOps, wholeWords } from './unassigned.ts';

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
