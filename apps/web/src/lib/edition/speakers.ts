/**
 * The speakers of an edition: who they are, who is likely to speak next, and
 * the operations that put a speaker into the text or change one. A speaker is
 * the editors' annotation, an object among the words; the persons of an
 * edition are the names its speakers have, and are stored nowhere else. Pure.
 */
import {
  DEFAULT_FOLD,
  fold,
  isBreak,
  isObj,
  isToken,
  newId,
  type Id,
  type Item,
  type Obj,
  type Op,
  type SegmentStart,
  type Stream,
} from '@varians/core';

/** Where the speaker field stands, and what it does there. */
export type SpeakerPlace =
  /** There is a speaker: it is changed or removed. */
  | { kind: 'change'; id: Id }
  /** A new one goes before this word. */
  | { kind: 'before'; id: Id }
  /** A new one takes the place of this word. */
  | { kind: 'instead'; id: Id }
  /** No word is at the caret: a new one goes after this item, or to the start of the text. */
  | { kind: 'after'; id: Id | null };

export function isSpeaker(item: Item | undefined): item is Obj {
  return isObj(item) && item.type === 'paratext' && item.attrs?.type === 'speaker';
}

function nameOf(speaker: Obj): string {
  return (speaker.text ?? '').trim();
}

/** The persons of the edition, in the order they first speak. */
export function personsOf(stream: Stream): string[] {
  const names = new Set<string>();
  for (const item of stream.items) if (isSpeaker(item) && nameOf(item)) names.add(nameOf(item));
  return [...names];
}

/** How many places a person speaks at. */
export function placesOf(stream: Stream, name: string): number {
  return stream.items.filter((item) => isSpeaker(item) && nameOf(item) === name).length;
}

/** The speaker that stands at an item: before it, with nothing but other things that are no words between them. */
function speakerBefore(items: readonly Item[], index: number): Obj | null {
  for (let i = index - 1; i >= 0 && isObj(items[i]); i--) {
    const item = items[i];
    if (isSpeaker(item)) return item;
  }
  return null;
}

/** The first part of the word an item is a part of, where the edition divides the word at a line's end. */
function headOfWord(items: readonly Item[], index: number): number {
  let head = index;
  for (let i = index - 1; i >= 0; i--) {
    const item = items[i]!;
    if (isBreak(item)) continue;
    if (!isToken(item) || !item.joinNext) break;
    head = i;
  }
  return head;
}

/**
 * Where a speaker goes for a caret or a selection. A selected word gives way
 * to it (a name that was copied with the text); else it goes before the word
 * the caret is in, or the first one selected, and never divides it. Where that
 * word has a speaker already, that one is changed.
 */
export function speakerPlace(
  stream: Stream,
  at: {
    /** The word the caret stands in, or the first one selected. */
    word: Id | null;
    /** The one word a selection covers, which gives way. */
    instead?: Id | null;
    /** Where nothing is at the caret: the item before it. */
    after?: Id | null;
  },
): SpeakerPlace {
  const { items } = stream;
  const name = items.findIndex((item) => item.id === at.instead);
  if (name >= 0) {
    const item = items[name];
    // A part of a divided word is not a word.
    if (isToken(item) && !item.joinNext && headOfWord(items, name) === name)
      return { kind: 'instead', id: item.id };
  }
  const word = at.word === null ? -1 : items.findIndex((item) => item.id === at.word);
  if (word >= 0) {
    const head = headOfWord(items, word);
    const there = speakerBefore(items, head);
    return there ? { kind: 'change', id: there.id } : { kind: 'before', id: items[head]!.id };
  }
  const after = at.after ?? null;
  const index = after === null ? -1 : items.findIndex((item) => item.id === after);
  const there = speakerBefore(items, index + 1);
  if (there) return { kind: 'change', id: there.id };
  return { kind: 'after', id: index < 0 ? null : after };
}

/** The position in the stream a place is at; -1 where what it names is no longer in the text. */
function positionOf(stream: Stream, place: SpeakerPlace): number {
  if (place.kind === 'after' && place.id === null) return 0;
  const at = stream.items.findIndex((item) => item.id === place.id);
  return at >= 0 && place.kind === 'after' ? at + 1 : at;
}

/**
 * Who is likely to speak at a place: the last to speak before it who is not
 * the one speaking there, so that in a dialogue of two it is the other. Null
 * where fewer than two have spoken.
 */
export function proposedSpeaker(stream: Stream, place: SpeakerPlace): string | null {
  let speaking: string | null = null;
  for (let i = positionOf(stream, place) - 1; i >= 0; i--) {
    const item = stream.items[i];
    if (!isSpeaker(item) || !nameOf(item)) continue;
    if (speaking === null) speaking = nameOf(item);
    else if (nameOf(item) !== speaking) return nameOf(item);
  }
  return null;
}

const key = (name: string) => fold(name, { ...DEFAULT_FOLD, stripDiacritics: true }).trim();

export interface SpeakerMatches {
  /** The persons listed, in the order they first speak. */
  persons: string[];
  /** What was typed, where it can be put in as a name no person has yet. */
  fresh: string | null;
  /** What Enter takes. */
  first: string | null;
}

/**
 * What the field lists for what is typed: the persons whose names begin so,
 * without regard to accents and capitals, and the name as typed where no
 * person has it. Where a speaker is changed (`current`) and only the spelling
 * of its name is, what is typed is a new name and not the old one again.
 */
export function matchSpeakers(
  persons: readonly string[],
  typed: string,
  current: string | null = null,
): SpeakerMatches {
  const name = typed.normalize('NFC').trim();
  if (name === '') return { persons: [...persons], fresh: null, first: null };
  const wanted = key(name);
  const respelt = current !== null && name !== current && key(current) === wanted;
  const listed = persons.filter(
    (person) => key(person).startsWith(wanted) && !(respelt && person === current),
  );
  // The one whose whole name was typed before those whose names go on.
  listed.sort((a, b) => Number(key(b) === wanted) - Number(key(a) === wanted));
  const fresh = persons.includes(name) ? null : name;
  const exact = listed.includes(name) ? name : undefined;
  return { persons: listed, fresh, first: exact ?? listed[0] ?? fresh };
}

/**
 * The person a digit takes: the one of that number in the list, unless the
 * digit goes on with a name that is being typed (Στρατιώτης 1).
 */
export function personByNumber(listed: readonly string[], typed: string, digit: number) {
  const name = typed.normalize('NFC');
  if (name.trim() !== '') {
    const on = key(`${name}${digit}`);
    if (listed.some((person) => key(person).startsWith(on))) return null;
  }
  return listed[digit - 1] ?? null;
}

/**
 * The operations that put a speaker in at a place. Put directly before the
 * first word of a segment, or in its place, the speaker is what the segment
 * begins with, as everything is that is put in there.
 */
export function speakerOps(
  stream: Stream,
  place: SpeakerPlace,
  name: string,
  ids: () => Id = newId,
): Op[] {
  const text = name.normalize('NFC').trim();
  if (text === '') return [];
  const { items } = stream;
  if (place.kind === 'change') return renameOps(stream, place.id, text, false);
  const speaker = (segment?: SegmentStart): Obj => ({
    kind: 'object',
    id: ids(),
    type: 'paratext',
    attrs: { type: 'speaker' },
    text,
    ...(segment ? { segment } : {}),
  });
  const at = positionOf(stream, place);
  if (at < 0) return [];
  const next = items[at];
  if (place.kind === 'instead')
    return isToken(next) ? [{ t: 'replace', ids: [next.id], items: [speaker(next.segment)] }] : [];
  const after = at > 0 ? items[at - 1]!.id : null;
  if (!next || isBreak(next) || !next.segment) return [{ t: 'insert', after, items: [speaker()] }];
  return [
    { t: 'set', id: next.id, fields: { segment: null } },
    { t: 'insert', after, items: [speaker(next.segment)] },
  ];
}

/** The operations that give a speaker another name, and with `everywhere` the same person wherever they speak. */
export function renameOps(stream: Stream, id: Id, name: string, everywhere: boolean): Op[] {
  const text = name.normalize('NFC').trim();
  const speaker = stream.items.find((item) => item.id === id);
  if (text === '' || !isSpeaker(speaker)) return [];
  const old = nameOf(speaker);
  return stream.items.flatMap((item): Op[] =>
    isSpeaker(item) &&
    (item.id === id || (everywhere && nameOf(item) === old)) &&
    item.text !== text
      ? [{ t: 'set', id: item.id, fields: { text } }]
      : [],
  );
}
