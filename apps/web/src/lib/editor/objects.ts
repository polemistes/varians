/**
 * What stands in the text and is no word: what can be said of each kind in
 * its window, and what changes when it is said. Pure.
 */

import { isNotTranscribed, type Obj } from '@varians/core';
import { objectStrings as t } from '../strings/editor.ts';

/**
 * What a window asks of an object: its text (a note, a heading, a speaker, a
 * drawing's description), its extent in letters or lines (a gap, a space),
 * its extent in words (a lacuna), or nothing (a sign, which is what it is).
 */
export type ObjectAsks = 'text' | 'extent' | 'lacuna' | 'nothing';

export function objectAsks(obj: Pick<Obj, 'type'>): ObjectAsks {
  switch (obj.type) {
    case 'gap':
    case 'space':
      return 'extent';
    case 'lacuna':
      return 'lacuna';
    case 'mark':
      return 'nothing';
    default:
      return 'text';
  }
}

/** The name of an object, for its window's title. */
export function objectName(obj: Pick<Obj, 'type' | 'attrs'>): string {
  if (obj.type === 'paratext') return t.paratext[String(obj.attrs?.type)] ?? t.kinds.paratext!;
  if (obj.type === 'gap' && isNotTranscribed(obj.attrs)) return t.notTranscribed;
  return t.kinds[obj.type] ?? obj.type;
}

/** The signs of the carrier that have a character of their own, by the names EpiDoc and papyri.info give them. */
const SIGNS: Record<string, string> = {
  dicolon: '\u2236',
  dipunct: '\u2236',
  tripunct: '\u22ee',
  middot: '\u00b7',
  'high-punctus': '\u02d9',
  'low-punctus': '.',
  apostrophe: '\u2019',
  dash: '\u2013',
  'slanting-stroke': '/',
  'long-vertical-bar': '|',
  stauros: '\u2629',
  filler: '\u2015',
  paragraphos: '\u2015',
  'horizontal-rule': '\u2015\u2015\u2015',
  'wavy-line': '\u223c\u223c\u223c',
  'diple-obelismene': '>\u2015',
};

/** The name a sign of the carrier has in its source: `paragraphos`, `dipunct`; empty where it has none. */
export function signName(obj: Pick<Obj, 'attrs'>): string {
  const name = obj.attrs?.g ?? obj.attrs?.rend;
  return typeof name === 'string' ? name : '';
}

/** A sign of the carrier as the text shows it: the character given for it, else its own, else its name. */
export function signOf(obj: Pick<Obj, 'attrs' | 'text'>): string {
  const name = signName(obj);
  return obj.text || SIGNS[name] || name.replaceAll('-', ' ') || t.kinds.mark!;
}

/** What a window holds of an object. */
export interface ObjectValues {
  text: string;
  /** How many letters or lines; null where it is not said. */
  quantity: number | null;
  unit: 'character' | 'line';
}

export function valuesOf(obj: Obj): ObjectValues {
  const { quantity, unit, extent } = obj.attrs ?? {};
  return {
    text: obj.type === 'lacuna' ? String(extent ?? '') : (obj.text ?? ''),
    quantity: typeof quantity === 'number' ? quantity : null,
    unit: unit === 'line' ? 'line' : 'character',
  };
}

/** The fields to set on an object for what its window now holds; null where that is what it held. */
export function objectChange(obj: Obj, values: ObjectValues): Record<string, unknown> | null {
  const before = valuesOf(obj);
  const text = values.text.trim();
  switch (objectAsks(obj)) {
    case 'nothing':
      return null;
    case 'text':
      return text === before.text ? null : { text: text === '' ? null : text };
    case 'lacuna': {
      if (text === before.text) return null;
      const { extent: _extent, ...rest } = obj.attrs ?? {};
      return { attrs: text === '' ? rest : { ...rest, extent: text } };
    }
    case 'extent': {
      const { quantity } = values;
      if (
        quantity === before.quantity &&
        (quantity === null || values.unit === (obj.attrs?.unit ?? 'character'))
      )
        return null;
      // What the source said of an extent it did not know exactly gives way to the number.
      const {
        quantity: _quantity,
        unit: _unit,
        extent: _extent,
        atLeast: _atLeast,
        atMost: _atMost,
        ...rest
      } = obj.attrs ?? {};
      return { attrs: quantity === null ? rest : { ...rest, quantity, unit: values.unit } };
    }
  }
}
