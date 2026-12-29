/**
 * Small pure pieces of the workbench's screen: how many lines a page has, and
 * what a conflict set aside.
 */

import { gapText, isBreak, isObj, isToken, lines, type Op, type Stream } from '@varians/core';

/** Lines of a page that hold words or objects. */
export function lineCount(stream: Stream): number {
  let n = 0;
  for (const line of lines(stream)) {
    for (let i = line.from; i < line.to; i++) {
      const item = stream.items[i];
      if (isToken(item) || isObj(item)) {
        n++;
        break;
      }
    }
  }
  return n;
}

export interface SetAside {
  /** Words typed or changed that were set aside, as they read. */
  words: string[];
  /** Items whose removal was set aside. */
  removed: number;
  /** Other changes (marks, joins, segment starts, breaks). */
  other: number;
}

/** What a list of operations set aside at a conflict did, in words a person can check. */
export function describeSetAside(ops: Op[]): SetAside {
  const words: string[] = [];
  let removed = 0;
  let other = 0;
  for (const op of ops) {
    switch (op.t) {
      case 'insert':
      case 'replace':
        for (const item of op.items) {
          if (isToken(item)) words.push(item.norm ?? item.form);
          else if (!isBreak(item)) other++;
        }
        if (op.t === 'replace') removed += op.ids.length;
        break;
      case 'delete':
        removed += op.ids.length;
        break;
      case 'set': {
        const value = op.fields.norm ?? op.fields.form;
        if (typeof value === 'string') words.push(value);
        else other++;
        break;
      }
      default:
        other++;
    }
  }
  return { words: [...new Set(words)], removed, other };
}

/**
 * The written form without word division: the words of each line
 * run together as the witness writes them, with a space or an interpunct
 * only where one is recorded before a word.
 */
export function asWrittenLines(stream: Stream): string[] {
  return lines(stream).map((line) => {
    let out = '';
    for (let i = line.from; i < line.to; i++) {
      const item = stream.items[i]!;
      if (isToken(item)) {
        if (out && item.sep === 'interpunct') out += '·';
        else if (out && item.sep === 'space') out += ' ';
        out += item.form;
      } else if (isObj(item) && item.type === 'gap') out += gapText(item.attrs ?? {});
    }
    return out;
  });
}
