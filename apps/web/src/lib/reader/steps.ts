/**
 * The parts of a line of the edition by who speaks them. In verse, where the
 * speakers stand in the margin or on a line of their own, a speaker within a
 * line (a verse divided between two or more) begins a new row on the page:
 * his name stands where the names stand, and his words are set in to where
 * the words before them ended. The text is not changed by it: the verse is
 * one line, with one number.
 */
import type { Lineation } from '@varians/core';
import { plainLine, type Printed } from './marks';

export type Speaker = Extract<Printed, { kind: 'paratext' }>;

export interface LinePart {
  /** Who speaks the part: names that stand apart from its words. Those that stand among the words are in `pieces`. */
  speakers: Speaker[];
  pieces: Printed[];
  /** The words of the line before the part and after it, as they are printed: how far it is set in, and how much room the whole line asks for. */
  before: string;
  after: string;
}

const isSpeaker = (piece: Printed): piece is Speaker =>
  piece.kind === 'paratext' && piece.type === 'speaker';

/** What is spoken: a name before it opens the line, and a name after it begins a part of its own. */
const isSpoken = (piece: Printed): boolean =>
  piece.kind === 'token' || piece.kind === 'lacuna' || piece.kind === 'gap';

/**
 * The parts of a line, in order: at least one. A name that opens a line
 * stands apart in prose too, but a paragraph of prose is one part, with the
 * names within it among its words.
 */
export function partsOf(
  pieces: Printed[],
  lineation: Lineation,
  display: 'inline' | 'margin' | 'own-line',
): LinePart[] {
  const parts: LinePart[] = [{ speakers: [], pieces: [], before: '', after: '' }];
  let spoken = false;
  for (const piece of pieces) {
    if (display !== 'inline' && isSpeaker(piece)) {
      if (spoken && lineation === 'verse') {
        parts.push({ speakers: [], pieces: [], before: '', after: '' });
        spoken = false;
      }
      if (!spoken) {
        parts[parts.length - 1]!.speakers.push(piece);
        continue;
      }
    }
    spoken ||= isSpoken(piece);
    parts[parts.length - 1]!.pieces.push(piece);
  }
  const texts = parts.map((part) => plainLine(part.pieces));
  parts.forEach((part, k) => {
    part.before = texts.slice(0, k).join(' ');
    part.after = texts.slice(k + 1).join(' ');
  });
  return parts;
}
