import { describe, expect, it } from 'vitest';
import { sequentialIds } from '../ids.ts';
import { correctionPairs, sideTokens } from './correction.ts';
import type { Break, Item, Mark, Token } from './items.ts';

/** Words written `-ab` for deleted, `+ab` for added and plain; `/` is a line break and `//` a paragraph's. */
function text(written: string): Item[] {
  const ids = sequentialIds();
  return written.split(' ').map((word): Item => {
    if (word === '/' || word === '//')
      return { kind: 'break', id: ids(), type: word === '/' ? 'line' : 'paragraph' } as Break;
    const joinNext = word.endsWith('=');
    const form = word.replace(/^[-+]|=$/gu, '');
    const kind = word.startsWith('-') ? 'del' : word.startsWith('+') ? 'add' : null;
    const marks: Mark[] = kind ? [{ kind: 'subst' }, { kind, attrs: { hand: 'h2' } }] : [];
    return {
      kind: 'token',
      id: ids(),
      form,
      ...(marks.length ? { marks } : {}),
      ...(joinNext ? { joinNext: true } : {}),
    } as Token;
  });
}

const pairs = (written: string) => {
  const items = text(written);
  return correctionPairs(items).map(
    (pair) =>
      (['del', 'add'] as const)
        .map((side) =>
          sideTokens(items, pair, side)
            .map((t) => t.form)
            .join(' '),
        )
        .join(' > ') + ` ${pair.first}`,
  );
};

describe('correctionPairs', () => {
  it('ties a deleted word and the one added for it, in either order', () => {
    expect(pairs('a -b +c d')).toEqual(['b > c del']);
    expect(pairs('a +c -b d')).toEqual(['b > c add']);
  });

  it('takes several words for one, and corrections that follow one another apart', () => {
    expect(pairs('-a -b +c')).toEqual(['a b > c del']);
    expect(pairs('-a +b -c +d')).toEqual(['a > b del', 'c > d del']);
    expect(pairs('+b -a +d -c')).toEqual(['a > b add', 'c > d add']);
  });

  it('goes on over a line break, and not over a paragraph or another word', () => {
    expect(pairs('-a / +b')).toEqual(['a > b del']);
    expect(pairs('-a= / -b +c')).toEqual(['a b > c del']);
    expect(pairs('-a // +b')).toEqual([]);
    expect(pairs('-a x +b')).toEqual([]);
  });

  it('may be of one part of a divided word alone', () => {
    expect(pairs('a= / -b +c')).toEqual(['b > c del']);
    expect(pairs('+b -a= / c')).toEqual(['a > b add']);
  });

  it('is none where one side is wanting, or the two are one word', () => {
    expect(pairs('a -b c')).toEqual([]);
    expect(pairs('-a -b= +c')).toEqual([]);
  });

  it('is none of letters, nor of words that are not tied', () => {
    const letters = text('-abc +abd');
    (letters[0] as Token).marks![1] = { kind: 'del', from: 0, to: 1 };
    expect(correctionPairs(letters)).toEqual([]);
    const loose = text('-abc +abd');
    for (const item of loose) (item as Token).marks!.shift();
    expect(correctionPairs(loose)).toEqual([]);
    const stop = text('-abc +abd.');
    (stop[1] as Token).marks![1] = { kind: 'add', from: 0, to: 3 };
    expect(correctionPairs(stop)).toHaveLength(1);
  });
});
