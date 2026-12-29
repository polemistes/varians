/**
 * Where words added to a witness stand: the values of `place` on a mark
 * `add`, which are those of TEI P5 and EpiDoc for `<add place>`, and their
 * words. The window of a correction offers a few of them; any other that came
 * with an import is told in words too, and is kept.
 */
import { editorStrings } from './labels.ts';

/** The values a scholar is offered, in the order of the list. */
export const ADDITION_PLACES = ['inline', 'above', 'below', 'margin', 'overstrike'] as const;

export interface PlaceOption {
  value: string;
  label: string;
}

/** A place in words, "above the line"; TEI lets an addition name several. A value that is none of these is given as it came. */
export function placeWords(value: string): string {
  return value
    .split(/\s+/u)
    .filter(Boolean)
    .map((one) => editorStrings.additionPlaces[one] ?? one)
    .join(', ');
}

/** The choices for the place of words added: nothing said of it, those offered, and the current value when it is none of these. */
export function placeOptions(notStated: string, current?: string): PlaceOption[] {
  const values: string[] = [...ADDITION_PLACES];
  if (current && !values.includes(current)) values.push(current);
  const label = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
  return [
    { value: '', label: notStated },
    ...values.map((value) => ({ value, label: label(placeWords(value)) })),
  ];
}
