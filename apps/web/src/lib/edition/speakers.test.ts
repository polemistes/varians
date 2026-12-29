import { describe, expect, it } from 'vitest';
import { applyOps, segmentIds, type Item, type Stream } from '@varians/core';
import {
  matchSpeakers,
  personByNumber,
  personsOf,
  placesOf,
  proposedSpeaker,
  renameOps,
  speakerOps,
  speakerPlace,
} from './speakers.ts';

/**
 * A text from words: `@name` a speaker, `/` a line break, `5:word` the first
 * word of a segment, `word-` the first part of a divided word.
 */
function textOf(source: string): Stream {
  let n = 0;
  const items = source.split(' ').map((part): Item => {
    const id = `i${++n}`;
    if (part === '/') return { kind: 'break', id, type: 'line' };
    const [, segmentId, word] = /^(?:(\d+):)?(.*)$/u.exec(part)!;
    const segment = segmentId ? { segment: { segmentId } } : {};
    if (word!.startsWith('@'))
      return {
        kind: 'object',
        id,
        type: 'paratext',
        attrs: { type: 'speaker' },
        text: word!.slice(1),
        ...segment,
      };
    const joined = word!.endsWith('-');
    return {
      kind: 'token',
      id,
      form: joined ? word!.slice(0, -1) : word!,
      ...(joined ? { joinNext: true } : {}),
      ...segment,
    };
  });
  return { items };
}

function shown(stream: Stream): string {
  return stream.items
    .map((item) => {
      if (item.kind === 'break') return '/';
      const segment = item.segment ? `${item.segment.segmentId}:` : '';
      return segment + (item.kind === 'object' ? `@${item.text}` : item.form);
    })
    .join(' ');
}

const id = (stream: Stream, form: string) =>
  stream.items.find((item) => item.kind === 'token' && item.form === form)!.id;

/** The text after a speaker is put in for a caret in a word. */
function put(source: string, word: string, name: string, instead = false): string {
  const stream = textOf(source);
  const at = id(stream, word);
  const place = speakerPlace(stream, { word: at, instead: instead ? at : null });
  return shown(applyOps(stream, speakerOps(stream, place, name)).stream);
}

describe('where a speaker goes', () => {
  it('before the word the caret is in, taking over the beginning of its segment', () => {
    expect(put('5:aa bb / 6:cc dd', 'bb', 'Λυ')).toBe('5:aa @Λυ bb / 6:cc dd');
    expect(put('5:aa bb / 6:cc dd', 'cc', 'Λυ')).toBe('5:aa bb / 6:@Λυ cc dd');
    expect(put('5:aa bb', 'aa', 'Λυ')).toBe('5:@Λυ aa bb');
  });

  it('never dividing a word, and before the first part of a divided one', () => {
    expect(put('5:aa bb- / bc dd', 'bc', 'Λυ')).toBe('5:aa @Λυ bb / bc dd');
  });

  it('in place of a selected word, with the segment the word began', () => {
    expect(put('5:aa / 6:λυ cc dd', 'λυ', 'Λυσιστράτη', true)).toBe('5:aa / 6:@Λυσιστράτη cc dd');
    // A part of a divided word is no name: it stays.
    expect(put('5:aa bb- / bc dd', 'bc', 'Λυ', true)).toBe('5:aa @Λυ bb / bc dd');
  });

  it('is the speaker already there, when the word has one', () => {
    const stream = textOf('5:@Λυ aa bb');
    const place = speakerPlace(stream, { word: id(stream, 'aa') });
    expect(place).toEqual({ kind: 'change', id: 'i1' });
    expect(shown(applyOps(stream, speakerOps(stream, place, 'Κα')).stream)).toBe('5:@Κα aa bb');
  });

  it('after what stands before the caret, on a line with no word', () => {
    const stream = textOf('5:aa /');
    const place = speakerPlace(stream, { word: null, after: 'i2' });
    expect(shown(applyOps(stream, speakerOps(stream, place, 'Λυ')).stream)).toBe('5:aa / @Λυ');
    const empty: Stream = { items: [] };
    expect(speakerOps(empty, speakerPlace(empty, { word: null }), 'Λυ', () => 'n')).toEqual([
      {
        t: 'insert',
        after: null,
        items: [
          { kind: 'object', id: 'n', type: 'paratext', attrs: { type: 'speaker' }, text: 'Λυ' },
        ],
      },
    ]);
  });

  it('is nowhere when the word has gone from the text', () => {
    expect(speakerOps(textOf('aa'), { kind: 'before', id: 'gone' }, 'Λυ')).toEqual([]);
  });

  it('leaves the segments of the text as they were', () => {
    const stream = textOf('5:aa bb / 6:λυ cc');
    const place = speakerPlace(stream, { word: 'i4', instead: 'i4' });
    const after = applyOps(stream, speakerOps(stream, place, 'Λυ'));
    expect(segmentIds(after.stream)).toEqual(['5', '6']);
    expect(shown(applyOps(after.stream, after.reverse).stream)).toBe(shown(stream));
  });
});

describe('the persons', () => {
  const stream = textOf('@Λυ aa @Κα bb @Λυ cc @Μυ dd ee');

  it('are the names of the speakers, in the order they first speak', () => {
    expect(personsOf(stream)).toEqual(['Λυ', 'Κα', 'Μυ']);
    expect(placesOf(stream, 'Λυ')).toBe(2);
  });

  it('propose the last who is not speaking', () => {
    const at = (word: string) => proposedSpeaker(stream, { kind: 'before', id: id(stream, word) });
    expect(at('aa')).toBeNull();
    expect(at('bb')).toBe('Λυ');
    expect(at('cc')).toBe('Κα');
    expect(at('ee')).toBe('Λυ');
  });

  it('are renamed at one place or everywhere', () => {
    const one = applyOps(stream, renameOps(stream, 'i1', 'Λυσιστράτη', false)).stream;
    expect(personsOf(one)).toEqual(['Λυσιστράτη', 'Κα', 'Λυ', 'Μυ']);
    const all = applyOps(stream, renameOps(stream, 'i1', 'Λυσιστράτη', true)).stream;
    expect(personsOf(all)).toEqual(['Λυσιστράτη', 'Κα', 'Μυ']);
    expect(renameOps(stream, 'i1', 'Λυ', true)).toEqual([]);
  });
});

describe('what the field lists for what is typed', () => {
  const persons = ['Λυσιστράτη', 'Καλονίκη', 'Χορὸς γυναικῶν', 'Χορός'];

  it('is everyone to begin with, and those whose names begin so, whatever the accents and capitals', () => {
    expect(matchSpeakers(persons, '').persons).toEqual(persons);
    expect(matchSpeakers(persons, 'λυ')).toEqual({
      persons: ['Λυσιστράτη'],
      fresh: 'λυ',
      first: 'Λυσιστράτη',
    });
    expect(matchSpeakers(persons, 'καλονικη').first).toBe('Καλονίκη');
  });

  it('puts the name that is typed whole before those that go on', () => {
    expect(matchSpeakers(persons, 'χοροσ').persons).toEqual(['Χορός', 'Χορὸς γυναικῶν']);
    expect(matchSpeakers(persons, 'Χορός')).toMatchObject({ fresh: null, first: 'Χορός' });
  });

  it('takes a name no person has as it is typed', () => {
    expect(matchSpeakers(persons, 'Μυρρίνη')).toEqual({
      persons: [],
      fresh: 'Μυρρίνη',
      first: 'Μυρρίνη',
    });
  });

  it('takes a new spelling of the name that is changed, and not the old one again', () => {
    expect(matchSpeakers(['Λυσιστρατη', 'Καλονίκη'], 'Λυσιστράτη', 'Λυσιστρατη').first).toBe(
      'Λυσιστράτη',
    );
  });

  it('takes a person by the number, unless the digit goes on with a name', () => {
    expect(personByNumber(persons, '', 2)).toBe('Καλονίκη');
    expect(personByNumber(persons, '', 7)).toBeNull();
    const soldiers = ['Στρατιώτης 2', 'Στρατιώτης 1'];
    expect(personByNumber(soldiers, 'Στρατιώτης ', 1)).toBeNull();
    expect(personByNumber(soldiers, 'στρ', 1)).toBe('Στρατιώτης 2');
  });
});
