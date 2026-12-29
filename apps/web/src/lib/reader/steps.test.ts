import { describe, expect, it } from 'vitest';
import type { Item } from '@varians/core';
import { plainLine, printLine } from './marks';
import { partsOf } from './steps';

let n = 0;
/** A line from words: `Λυ:` a speaker, `(…)` a stage direction, `***` a lacuna. */
function line(text: string): Item[] {
  return text.split(' ').map((word): Item => {
    const id = `i${++n}`;
    const paratext = (type: string, content: string): Item => ({
      kind: 'object',
      id,
      type: 'paratext',
      text: content,
      attrs: { type },
    });
    if (word.endsWith(':')) return paratext('speaker', word.slice(0, -1));
    if (word.startsWith('(')) return paratext('stage', word);
    if (word === '***') return { kind: 'object', id, type: 'lacuna' };
    return { kind: 'token', id, form: word };
  });
}

type Args = [
  text: string,
  lineation?: 'verse' | 'prose',
  display?: 'inline' | 'margin' | 'own-line',
];
const parts = (...[text, lineation = 'verse', display = 'margin']: Args) =>
  partsOf(printLine(line(text)), lineation, display);
/** Each part as its speakers and its words. */
const shown = (...args: Args) =>
  parts(...args).map((p) => [p.speakers.map((x) => x.text).join(' '), plainLine(p.pieces)]);

describe('partsOf', () => {
  it('makes a part of a verse for each speaker within it', () => {
    const verse = 'Κα: πηλίκον τι; Λυ: μέγα. Κα: μῶν καὶ παχύ;';
    expect(shown(verse)).toEqual([
      ['Κα', 'πηλίκον τι;'],
      ['Λυ', 'μέγα.'],
      ['Κα', 'μῶν καὶ παχύ;'],
    ]);
    expect(shown(verse, 'verse', 'own-line')).toEqual(shown(verse));
    expect(parts(verse).map((p) => [p.before, p.after])).toEqual([
      ['', 'μέγα. μῶν καὶ παχύ;'],
      ['πηλίκον τι;', 'μῶν καὶ παχύ;'],
      ['πηλίκον τι; μέγα.', ''],
    ]);
  });

  it('has one part where one speaks, and where none is named', () => {
    expect(shown('Λυ: χαῖρʼ ὦ Καλονίκη')).toEqual([['Λυ', 'χαῖρʼ ὦ Καλονίκη']]);
    expect(shown('χαῖρʼ ὦ Καλονίκη')).toEqual([['', 'χαῖρʼ ὦ Καλονίκη']]);
    expect(shown('Λυ:')).toEqual([['Λυ', '']]);
    expect(partsOf([], 'verse', 'margin')).toEqual([
      { speakers: [], pieces: [], before: '', after: '' },
    ]);
  });

  it('leaves the names where they stand among the words, and in a paragraph of prose', () => {
    expect(shown('Κα: τί; Λυ: μέγα.', 'verse', 'inline')).toEqual([['', 'Κα τί; Λυ μέγα.']]);
    // The name that opens a paragraph of prose stands apart, as in verse.
    expect(shown('Κα: τί; Λυ: μέγα.', 'prose')).toEqual([['Κα', 'τί; Λυ μέγα.']]);
  });

  it('counts a lacuna as spoken, and a stage direction not', () => {
    expect(shown('*** Λυ: μέγα.')).toEqual([
      ['', '***'],
      ['Λυ', 'μέγα.'],
    ]);
    expect(shown('(ἐξέρχεται) Λυ: μέγα. (βλέπει) Κα: τί;')).toEqual([
      ['Λυ', '(ἐξέρχεται) μέγα. (βλέπει)'],
      ['Κα', 'τί;'],
    ]);
  });

  it('keeps two names together, and a name with nothing after it', () => {
    expect(shown('τί; Λυ: Κα: μέγα. Μυ:')).toEqual([
      ['', 'τί;'],
      ['Λυ Κα', 'μέγα.'],
      ['Μυ', ''],
    ]);
  });
});
