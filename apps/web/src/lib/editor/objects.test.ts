import { describe, expect, it } from 'vitest';
import {
  NOT_TRANSCRIBED_ATTRS,
  fromText,
  sequentialIds,
  type Mark,
  type Obj,
  type Stream,
  type Token,
} from '@varians/core';
import { buildDecorations, gapLabel, objectLabel } from './decorations.ts';
import { tooltipRows } from './editor.ts';
import { buildModel } from './model.ts';
import { objectAsks, objectChange, objectName, valuesOf } from './objects.ts';

const gap = (attrs: NonNullable<Obj['attrs']>): Obj => ({
  kind: 'object',
  id: 'g',
  type: 'gap',
  attrs,
});

describe('the tooltip of a marked word', () => {
  const rows = (form: string, ...marks: Mark[]) => {
    const stream = fromText(form, { lang: 'grc', ids: sequentialIds() });
    (stream.items[0] as Token).marks = marks;
    return tooltipRows(buildModel(stream, { form: 'written' }), stream.items[0]!, () => '2');
  };

  it('names the letters a mark is on, and none where it covers the word', () => {
    expect(rows('ἐλθεῖν.', { kind: 'add', from: 0, to: 6, attrs: { hand: 'h2' } })).toEqual([
      ['added', 'hand 2'],
    ]);
    expect(
      rows('εἰρειημένον', { kind: 'del', from: 3, to: 5 }, { kind: 'add', from: 5, to: 6 }),
    ).toEqual([
      ['deleted ει', ''],
      ['added η', ''],
    ]);
  });

  it('says where what was added stands', () => {
    const above = { place: 'above', hand: 'h2' };
    expect(rows('δʼ', { kind: 'add', attrs: above })).toEqual([['added above the line', 'hand 2']]);
    expect(rows('εἰρημένον', { kind: 'add', from: 3, to: 4, attrs: { place: 'left' } })).toEqual([
      ['added η at the left', ''],
    ]);
    const stream = fromText('ἐνθεῖν ἐλθεῖν', { lang: 'grc', ids: sequentialIds() });
    const [first, second] = stream.items as [Token, Token];
    first.marks = [{ kind: 'subst' }, { kind: 'del', attrs: { hand: 'h2' } }];
    second.marks = [{ kind: 'subst' }, { kind: 'add', attrs: above }];
    const model = buildModel(stream, { form: 'written' });
    for (const token of [first, second])
      expect(tooltipRows(model, token, () => '2')).toEqual([
        ['ἐνθεῖν corrected to ἐλθεῖν above the line', 'hand 2'],
      ]);
  });
});

describe('a gap in the text of the editor', () => {
  it('shows the brackets of a loss, with its extent when it has one', () => {
    expect(gapLabel(gap({ reason: 'lost' }))).toBe('[...]');
    expect(gapLabel(gap({ reason: 'lost', quantity: 4, unit: 'character' }))).toBe('[ca. 4]');
  });

  it('says "not transcribed" when it marks a stretch as such, whatever its extent', () => {
    expect(gapLabel(gap({ ...NOT_TRANSCRIBED_ATTRS }))).toBe('not transcribed');
    expect(gapLabel(gap({ ...NOT_TRANSCRIBED_ATTRS, quantity: 3, unit: 'line' }))).toBe(
      'not transcribed',
    );
    expect(objectLabel(gap({ ...NOT_TRANSCRIBED_ATTRS }))).toBe('not transcribed');
  });

  it('is told in its tooltip by its label, without the reason it is stored by', () => {
    const stream: Stream = fromText('a b', { lang: 'en', ids: sequentialIds() });
    const model = buildModel(stream, { form: 'written' });
    expect(tooltipRows(model, gap({ ...NOT_TRANSCRIBED_ATTRS }))).toEqual([
      ['not transcribed', ''],
    ]);
    expect(
      tooltipRows(model, gap({ ...NOT_TRANSCRIBED_ATTRS, quantity: 3, unit: 'line' })),
    ).toEqual([['not transcribed', 'quantity: 3, unit: line']]);
    expect(tooltipRows(model, gap({ reason: 'lost' }))).toEqual([['gap', 'reason: lost']]);
  });

  it('is drawn as a widget like any gap, labelled so', () => {
    const stream = fromText('a b', { lang: 'en', ids: sequentialIds() });
    stream.items.splice(1, 0, gap({ ...NOT_TRANSCRIBED_ATTRS }));
    const model = buildModel(stream, { form: 'written' });
    const decorations = buildDecorations(model, false);
    const labels: string[] = [];
    const cursor = decorations.iter();
    for (; cursor.value; cursor.next()) {
      const widget = (cursor.value.spec as { widget?: { label?: string } }).widget;
      if (widget?.label !== undefined) labels.push(widget.label);
    }
    expect(labels).toEqual(['not transcribed']);
  });
});

describe('a sign of the carrier', () => {
  const sign = (attrs: Obj['attrs'], text?: string): Obj => ({
    kind: 'object',
    id: 'm',
    type: 'mark',
    ...(attrs ? { attrs } : {}),
    ...(text ? { text } : {}),
  });

  it('is shown as the sign it is, else by its name, and never as the word mark', () => {
    expect(objectLabel(sign({ g: 'dipunct' }))).toBe('\u2236');
    expect(objectLabel(sign({ rend: 'paragraphos', unit: 'undefined' }))).toBe('\u2015');
    expect(objectLabel(sign({ g: 'dipunct' }, ':'))).toBe(':');
    expect(objectLabel(sign({ g: 'chi-periestigmenon' }))).toBe('chi periestigmenon');
    expect(objectLabel(sign(undefined))).toBe('Sign');
  });

  it('is named by its tooltip', () => {
    const model = buildModel(fromText('a', { ids: sequentialIds() }), { form: 'written' });
    expect(tooltipRows(model, sign({ g: 'dipunct' }))).toEqual([['sign', 'dipunct']]);
  });
});

describe('the window of what is no word', () => {
  const note = (text?: string): Obj => ({
    kind: 'object',
    id: 'n',
    type: 'note',
    ...(text ? { text } : {}),
  });

  it('asks a note for its text, a gap for its extent, and a sign for nothing', () => {
    expect(objectAsks(note())).toBe('text');
    expect(objectAsks(gap({}))).toBe('extent');
    expect(objectAsks({ type: 'mark' })).toBe('nothing');
    expect(objectName(gap({ ...NOT_TRANSCRIBED_ATTRS }))).toBe('Not Transcribed');
    expect(objectName({ type: 'paratext', attrs: { type: 'speaker' } })).toBe('Speaker');
  });

  it('changes the text, and nothing where it stands as it was', () => {
    const values = (text: string) => ({ ...valuesOf(note()), text });
    expect(objectChange(note(), values(' in the margin '))).toEqual({ text: 'in the margin' });
    expect(objectChange(note('in the margin'), values('in the margin'))).toBeNull();
    expect(objectChange(note('in the margin'), values(''))).toEqual({ text: null });
  });

  it('gives a gap its number of letters or lines, in place of an extent not known', () => {
    const lost = gap({ reason: 'lost', extent: 'unknown', unit: 'character' });
    expect(valuesOf(lost)).toEqual({ text: '', quantity: null, unit: 'character' });
    expect(objectChange(lost, valuesOf(lost))).toBeNull();
    expect(objectChange(lost, { text: '', quantity: 3, unit: 'line' })).toEqual({
      attrs: { reason: 'lost', quantity: 3, unit: 'line' },
    });
    const counted = gap({ reason: 'illegible', quantity: 4, unit: 'character' });
    expect(objectChange(counted, valuesOf(counted))).toBeNull();
    expect(objectChange(counted, { ...valuesOf(counted), quantity: null })).toEqual({
      attrs: { reason: 'illegible' },
    });
  });

  it('gives a lacuna its extent in words', () => {
    const lacuna: Obj = { kind: 'object', id: 'l', type: 'lacuna', attrs: { reason: 'lost' } };
    const change = objectChange(lacuna, { ...valuesOf(lacuna), text: 'two verses' });
    expect(change).toEqual({ attrs: { reason: 'lost', extent: 'two verses' } });
  });
});
