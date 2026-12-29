/**
 * Plain text with segment numbering: find the numbering patterns a text
 * uses, then import it as a stream with the numbers stripped and their
 * labels attached to the tokens they govern.
 */

import { newId } from '../ids.ts';
import { nextValue } from '../scheme/scheme.ts';
import type { Stream } from '../stream/items.ts';
import { fromText, type FromTextOptions } from '../stream/text.ts';

export type NumberingKind = 'line-start-number' | 'bracketed' | 'every-line' | 'margin-every-n';

export interface NumberingPattern {
  kind: NumberingKind;
  /** Source of the regular expression that finds a number; its first group is the label. Applied to one line at a time. */
  regex: string;
  /** How many places matched. */
  matches: number;
  /** The first label found, or the first line for `every-line`. */
  sample: string;
  /** For `margin-every-n`: the number of lines between two numbers. */
  interval?: number;
}

export interface PlainTextOptions {
  /** The language of the words (a BCP 47 tag); plain text declares none, and without it the words have none. */
  lang?: string;
  /** The numbering to strip and attach; none when null or undefined, so `detectNumbering(text)[0]` can be passed as it is. */
  pattern?: NumberingPattern | null | undefined;
  ids?: () => string;
  /** A blank line makes a paragraph break instead of line breaks. */
  paragraphs?: boolean;
  /** A hyphen at a line end divides a word: the two parts are joined. */
  hyphenJoins?: boolean;
  /** The label of the first line, for `every-line` and for the lines before the first number of `margin-every-n`. */
  startLabel?: string;
  /** The label that follows a label; defaults to incrementing the last number or letter. */
  nextLabel?: (label: string) => string | null;
  /**
   * For `every-line`: the lines, by their places in the text from 0, that go
   * on with the line above, as the parts of a verse divided between speakers
   * do. Each comes in as one line with it, and in its segment.
   */
  continuing?: Iterable<number>;
}

export interface SegmentStartLabel {
  /** Index in the stream of the token the labelled stretch begins with. */
  itemIndex: number;
  label: string;
}

export interface PlainTextImport {
  stream: Stream;
  segmentStarts: SegmentStartLabel[];
  warnings: string[];
}

/** A line of a text of which every line is a segment, as it will be numbered. */
export interface NumberedLine {
  /** Its place in the text, from 0. Blank lines are not among the lines numbered, and count for their place. */
  line: number;
  text: string;
  /** It goes on with the line above, in the segment that one began. */
  continues: boolean;
  /** The label of the segment it begins; null where it begins none, where there is no first label, or where none follows the label before. */
  label: string | null;
}

export interface LineNumbering {
  /** The label of the first line. */
  startLabel?: string;
  /** The label that follows a label; defaults to incrementing the last number or letter. */
  nextLabel?: (label: string) => string | null;
  /** The lines that go on with the line above, by their places in the text from 0. */
  continuing?: Iterable<number>;
}

/** A label: 1, 1.5, 3:16, 17a, 1094a1. */
const LABEL = String.raw`\d+(?:[.:]\d+)*(?:[a-zA-Z]\d*)?`;
const LINE_START = String.raw`^[ \t]*(${LABEL})[.)]?[ \t]+(?=\S)`;
const LINE_END = String.raw`(?<=\S)[ \t]+(${LABEL})[ \t]*$`;
const MARGIN = `${LINE_START}|${LINE_END}`;
const BRACKETED = String.raw`[\[(](${LABEL})[\])]`;
const EVERY_LINE = String.raw`^.+$`;

/** The numbering patterns a text may use, best first. Empty when nothing looks like numbering. */
export function detectNumbering(text: string): NumberingPattern[] {
  const content = splitLines(text).filter((line) => line.trim() !== '');
  if (content.length === 0) return [];
  const found: { pattern: NumberingPattern; score: number }[] = [];

  const startRegex = new RegExp(LINE_START, 'u');
  const startLabels = content
    .map((line) => labelOf(startRegex.exec(line)))
    .filter((l): l is string => l !== null);
  const marginRegex = new RegExp(MARGIN, 'u');
  const marginHits: { at: number; label: string }[] = [];
  content.forEach((line, at) => {
    const label = labelOf(marginRegex.exec(line));
    if (label !== null) marginHits.push({ at, label });
  });
  const interval = regularInterval(marginHits);
  if (interval !== null) {
    found.push({
      score: 3,
      pattern: {
        kind: 'margin-every-n',
        regex: MARGIN,
        matches: marginHits.length,
        sample: marginHits[0]!.label,
        interval,
      },
    });
  }
  if (startLabels.length > 0) {
    const coverage = startLabels.length / content.length;
    found.push({
      score: (coverage >= 0.5 ? 2 : 1) + coverage,
      pattern: {
        kind: 'line-start-number',
        regex: LINE_START,
        matches: startLabels.length,
        sample: startLabels[0]!,
      },
    });
  }
  const bracketLabels = [...text.matchAll(new RegExp(BRACKETED, 'gu'))].map((m) => m[1]!);
  if (bracketLabels.length > 0) {
    found.push({
      score: bracketLabels.length >= 2 ? 2 + Math.min(1, bracketLabels.length / content.length) : 1,
      pattern: {
        kind: 'bracketed',
        regex: BRACKETED,
        matches: bracketLabels.length,
        sample: bracketLabels[0]!,
      },
    });
  }
  const verse =
    content.length >= 2 &&
    content.filter((line) => line.length <= 100).length / content.length >= 0.9;
  if (verse) {
    const numbered = found.some((f) => f.score >= 2);
    found.push({
      score: numbered ? 0.5 : 2.5,
      pattern: {
        kind: 'every-line',
        regex: EVERY_LINE,
        matches: content.length,
        sample: content[0]!.trim().slice(0, 60),
      },
    });
  }
  return found.sort((a, b) => b.score - a.score).map((f) => f.pattern);
}

/**
 * Numbers that stand on every nth line: the gaps between numbered lines
 * are multiples of one interval of at least two lines, and numeric labels
 * advance by the number of lines between them.
 */
function regularInterval(hits: { at: number; label: string }[]): number | null {
  if (hits.length < 2) return null;
  const gaps = hits.slice(1).map((hit, i) => hit.at - hits[i]!.at);
  const interval = Math.min(...gaps);
  if (interval < 2 || !gaps.every((gap) => gap % interval === 0)) return null;
  const numbers = hits.map((hit) => (/^\d+$/u.test(hit.label) ? Number(hit.label) : null));
  if (numbers.every((n) => n !== null)) {
    for (let i = 1; i < numbers.length; i++) {
      if (numbers[i]! - numbers[i - 1]! !== gaps[i - 1]) return null;
    }
  }
  return interval;
}

/**
 * The label the first line of a text has by the numbers in its margin, counted
 * back from the first of them; null where that is no number, or would come out
 * before 1.
 */
export function startOfMargin(text: string, pattern: NumberingPattern): string | null {
  const regex = new RegExp(pattern.regex, 'u');
  const content = splitLines(text).filter((line) => line.trim() !== '');
  for (const [before, line] of content.entries()) {
    const label = labelOf(regex.exec(line));
    if (label === null) continue;
    const start = /^\d+$/u.test(label) ? Number(label) - before : 0;
    return start >= 1 ? String(start) : null;
  }
  return null;
}

/**
 * The lines of a text of which every line is a segment, each with its label:
 * what the import makes of them, for whoever is to see it before it is made.
 */
export function numberLines(text: string, options: LineNumbering = {}): NumberedLine[] {
  const next = options.nextLabel ?? nextValue;
  const continuing = new Set(options.continuing);
  let label: string | null = null;
  let begun = false;
  return splitLines(text).flatMap((line, index): NumberedLine[] => {
    if (line.trim() === '') return [];
    const said = { line: index, text: line.trim() };
    if (begun && continuing.has(index)) return [{ ...said, continues: true, label: null }];
    label = begun ? (label === null ? null : next(label)) : (options.startLabel ?? null);
    begun = true;
    return [{ ...said, continues: false, label }];
  });
}

/** The parts a divided verse is thought to have at most. */
const MOST_PARTS = 6;

/**
 * The lines of a text that look like the later parts of a verse divided
 * between speakers: short lines that together have the length of a verse. A
 * proposal, by the lengths alone, for someone to look over: it knows nothing
 * of metre, and joins short verses among long ones too.
 */
export function proposeContinuing(text: string): number[] {
  const lines = numberLines(text).map(({ line, text }) => ({
    line,
    length: text.match(/\p{L}/gu)?.length ?? 0,
  }));
  if (lines.length < 2) return [];
  const sorted = lines.map((l) => l.length).sort((a, b) => a - b);
  // A whole verse is as long as the middle one of those that are not short.
  const high = sorted[Math.floor(0.9 * (sorted.length - 1))]!;
  const whole = sorted.filter((length) => length > 0.7 * high);
  const verse = whole[Math.floor(whole.length / 2)];
  if (!verse) return [];
  const short = 0.8 * verse;
  const cost = (length: number) => ((length - verse) / (0.2 * verse)) ** 2;
  // The division of the lines into verses that comes nearest to the length of a verse in all of them.
  const best = [0];
  const begins = [0];
  for (let end = 1; end <= lines.length; end++) {
    let length = 0;
    best[end] = Infinity;
    for (let from = end - 1; from >= Math.max(0, end - MOST_PARTS); from--) {
      length += lines[from]!.length;
      const joined = end - from > 1;
      if (
        joined &&
        (length > 1.35 * verse || Math.max(lines[from]!.length, lines[end - 1]!.length) > short)
      )
        break;
      const total = best[from]! + cost(length) + (joined ? 0.5 : 0);
      if (total < best[end]!) [best[end], begins[end]] = [total, from];
    }
  }
  const out: number[] = [];
  for (let end = lines.length; end > 0; end = begins[end]!)
    out.push(...lines.slice(begins[end]! + 1, end).map((l) => l.line));
  return out.sort((a, b) => a - b);
}

/** A place in the cleaned text where a label's stretch begins. */
interface Place {
  line: number;
  column: number;
  label: string;
}

/** Import plain text, stripping the numbers of a pattern and attaching their labels to tokens. */
export function importPlainText(text: string, options: PlainTextOptions = {}): PlainTextImport {
  const warnings: string[] = [];
  const lines = splitLines(text);
  const next = options.nextLabel ?? nextValue;
  const pattern = options.pattern ?? null;
  let cleaned = lines;
  let places: Place[] = [];
  if (pattern) {
    const regex = compile(pattern, warnings);
    if (pattern.kind === 'every-line') {
      ({ cleaned, places } = everyLine(
        lines,
        numberLines(text, options),
        options.hyphenJoins === true,
        warnings,
      ));
    } else if (regex && pattern.kind === 'margin-every-n') {
      ({ cleaned, places } = marginEveryN(lines, regex, options.startLabel, next, warnings));
    } else if (regex && pattern.kind === 'bracketed') {
      ({ cleaned, places } = bracketed(lines, regex));
    } else if (regex) {
      ({ cleaned, places } = lineStart(lines, regex));
    }
  }
  const textOptions: FromTextOptions = { ids: options.ids ?? newId };
  if (options.lang !== undefined) textOptions.lang = options.lang;
  if (options.paragraphs !== undefined) textOptions.paragraphs = options.paragraphs;
  if (options.hyphenJoins !== undefined) textOptions.hyphenJoins = options.hyphenJoins;
  const stream = fromText(cleaned.join('\n'), textOptions);
  const segmentStarts = attach(cleaned, places, stream, options.hyphenJoins === true, warnings);
  const seen = new Set<string>();
  for (const start of segmentStarts) {
    if (seen.has(start.label)) warnings.push(`Label ${start.label} appears more than once.`);
    seen.add(start.label);
  }
  return { stream, segmentStarts, warnings };
}

function compile(pattern: NumberingPattern, warnings: string[]): RegExp | null {
  if (pattern.kind === 'every-line') return null;
  try {
    return new RegExp(pattern.regex, pattern.kind === 'bracketed' ? 'gu' : 'u');
  } catch {
    warnings.push(
      `The numbering pattern "${pattern.regex}" is not a valid regular expression; no numbering was read.`,
    );
    return null;
  }
}

function lineStart(lines: string[], regex: RegExp): { cleaned: string[]; places: Place[] } {
  const places: Place[] = [];
  const cleaned = lines.map((line, index) => {
    const match = regex.exec(line);
    const label = labelOf(match);
    if (!match || label === null) return line;
    places.push({ line: index, column: 0, label });
    return line.slice(0, match.index) + line.slice(match.index + match[0].length);
  });
  return { cleaned, places };
}

function bracketed(lines: string[], regex: RegExp): { cleaned: string[]; places: Place[] } {
  const places: Place[] = [];
  const cleaned = lines.map((line, index) => {
    let removed = 0;
    for (const match of line.matchAll(regex)) {
      const label = labelOf(match);
      if (label === null) continue;
      places.push({ line: index, column: match.index - removed, label });
      removed += match[0].length;
    }
    return line.replace(regex, '');
  });
  return { cleaned, places };
}

function marginEveryN(
  lines: string[],
  regex: RegExp,
  startLabel: string | undefined,
  next: (label: string) => string | null,
  warnings: string[],
): { cleaned: string[]; places: Place[] } {
  const places: Place[] = [];
  let current: string | null = null;
  let stopped = false;
  let unlabeled = 0;
  const cleaned = lines.map((line, index) => {
    if (line.trim() === '') return line;
    const match = regex.exec(line);
    const label = labelOf(match);
    if (match && label !== null) {
      if (current !== null && !stopped) {
        const expected = next(current);
        if (expected !== label) {
          warnings.push(
            `Line ${index + 1} is numbered ${label}, but counting from the previous number gives ${expected ?? 'nothing'}.`,
          );
        }
      }
      current = label;
      stopped = false;
      places.push({ line: index, column: 0, label });
      return line.slice(0, match.index) + line.slice(match.index + match[0].length);
    }
    if (stopped) return line;
    if (current === null) {
      if (startLabel === undefined) {
        unlabeled++;
        return line;
      }
      current = startLabel;
    } else {
      const following = next(current);
      if (following === null) {
        warnings.push(
          `No label follows ${current}; the lines after it are unlabelled until the next number.`,
        );
        stopped = true;
        return line;
      }
      current = following;
    }
    places.push({ line: index, column: 0, label: current });
    return line;
  });
  if (unlabeled > 0) {
    warnings.push(
      `${unlabeled} line${unlabeled === 1 ? '' : 's'} before the first number ${unlabeled === 1 ? 'has' : 'have'} no label; give a start label to count them.`,
    );
  }
  return { cleaned, places };
}

/** Each line that goes on with the one above put together with it, and the labels where the lines now stand. */
function everyLine(
  lines: string[],
  numbered: NumberedLine[],
  hyphenJoins: boolean,
  warnings: string[],
): { cleaned: string[]; places: Place[] } {
  const byLine = new Map(numbered.map((n) => [n.line, n] as const));
  const cleaned: string[] = [];
  const places: Place[] = [];
  lines.forEach((line, index) => {
    const { continues = false, label = null } = byLine.get(index) ?? {};
    if (!continues) {
      if (label !== null) places.push({ line: cleaned.length, column: 0, label });
      cleaned.push(line);
      return;
    }
    // Blank lines between the parts of a verse are not lines of the text.
    while (cleaned.at(-1)!.trim() === '') cleaned.pop();
    const above = cleaned.pop()!.trimEnd();
    const divided = hyphenJoins && above.endsWith('-');
    cleaned.push(`${divided ? above.slice(0, -1) : `${above} `}${line.trimStart()}`);
  });
  const beginning = numbered.filter((n) => !n.continues);
  if (beginning[0]?.label === null) {
    warnings.push('Numbering every line needs a start label.');
  } else if (places.length < beginning.length)
    warnings.push(`No label follows ${places.at(-1)!.label}; the remaining lines are unlabelled.`);
  return { cleaned, places };
}

/** Attach the labels to the tokens of the stream: the first word at or after each label's place. */
function attach(
  cleaned: string[],
  places: Place[],
  stream: Stream,
  hyphenJoins: boolean,
  warnings: string[],
): SegmentStartLabel[] {
  if (places.length === 0) return [];
  const tokenIndexes: number[] = [];
  stream.items.forEach((item, index) => {
    if (item.kind === 'token') tokenIndexes.push(index);
  });
  const starts: { line: number; column: number }[] = [];
  cleaned.forEach((line, index) => {
    const text = hyphenJoins && index < cleaned.length - 1 ? line.replace(/-$/u, '') : line;
    for (const match of text.matchAll(/\S+/gu)) starts.push({ line: index, column: match.index });
  });
  if (starts.length !== tokenIndexes.length) {
    warnings.push(
      'The numbering could not be attached: the words of the text do not match its tokens.',
    );
    return [];
  }
  const out: SegmentStartLabel[] = [];
  let k = 0;
  for (const place of places) {
    while (k < starts.length) {
      const start = starts[k]!;
      if (start.line > place.line || (start.line === place.line && start.column >= place.column))
        break;
      k++;
    }
    if (k >= starts.length) {
      warnings.push(`Label ${place.label} has no text after it and was dropped.`);
      continue;
    }
    const itemIndex = tokenIndexes[k]!;
    const previous = out[out.length - 1];
    if (previous && previous.itemIndex === itemIndex) {
      warnings.push(
        `Label ${previous.label} has no text before label ${place.label} and was dropped.`,
      );
      out.pop();
    }
    out.push({ itemIndex, label: place.label });
  }
  return out;
}

function labelOf(match: RegExpMatchArray | RegExpExecArray | null): string | null {
  if (!match) return null;
  return match.slice(1).find((group) => group !== undefined) ?? match[0];
}

function splitLines(text: string): string[] {
  return text.replace(/\r\n?/gu, '\n').split('\n');
}
