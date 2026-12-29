import { describe, expect, it } from 'vitest';
import { attachToSites } from '../apparatus/attach.ts';
import { fromText } from '../stream/text.ts';
import { sequentialIds } from '../ids.ts';
import { units, type Unit } from '../stream/words.ts';
import type { Item } from '../stream/items.ts';
import { collate, type Collation, type CollationText } from './collate.ts';
import { conjecturedIn, type Conjectured } from './conjectured.ts';
import { collatePassages, type StreamText } from './passage.ts';

const unitsOf = (id: string, text: string): Unit[] => {
  const s = fromText(text, { lang: 'grc', ids: sequentialIds(id) });
  return units(s, 0, s.items.length);
};
const witness = (siglum: string, text: string): CollationText => ({
  id: siglum,
  siglum,
  units: unitsOf(siglum, text),
});

/** An edition whose words between `<` and `>` are a conjecture, on the lemma after a `|` in them. */
function edition(text: string): CollationText {
  const words: string[] = [];
  const conjectured: Conjectured[] = [];
  for (const part of text.split(/(<[^>]*>)/u)) {
    const [own, lemma] = part.replace(/[<>]/gu, '').split('|');
    const from = words.length;
    words.push(...own!.split(/\s+/u).filter(Boolean));
    if (part.startsWith('<'))
      conjectured.push({
        from,
        to: words.length,
        ...(lemma === undefined ? {} : { lemma: lemma.trim() ? unitsOf('l', lemma) : [] }),
      });
  }
  return { id: 'E', siglum: 'ed.', units: unitsOf('e', words.join(' ')), conjectured };
}

const say = (collation: Collation) =>
  collation.sites.map((site) =>
    site.readings.map((r) => `${r.text || '∅'} ${r.sigla.join(' ')}`).join(' : '),
  );
const variants = (base: string, ...witnesses: CollationText[]) =>
  say(collate(edition(base), witnesses));

describe('a conjecture that the edition prints', () => {
  const R = witness('R', 'ἐπʼ ὀλίγου γʼ εἴχετο');
  const V = witness('V', 'ἐπʼ ὀλίγου γὰρ εἴχετο');

  it('is a variant of its own over its own words, and the one beside it is what it was', () => {
    expect(variants('ἐπʼ ὀλίγου γʼ εἴχετο', R, V)).toEqual(['γʼ ed. R : γὰρ V']);
    expect(variants('ἐπʼ ὀλίγου γʼ <ὠχεῖτʼ ἄρα | εἴχετο>', R, V)).toEqual([
      'γʼ ed. R : γὰρ V',
      'ὠχεῖτʼ ἄρα ed. : εἴχετο R V',
    ]);
    // With one witness, which departs in both, and where the letters would join them.
    expect(variants('ἐπʼ ὀλίγου γʼ <ὠχεῖτʼ ἄρα | εἴχετο>', V)).toEqual([
      'γʼ ed. : γὰρ V',
      'ὠχεῖτʼ ἄρα ed. : εἴχετο V',
    ]);
    expect(variants('ἐπʼ ὀλίγου γʼ <ᾤχετʼ>', V)).toEqual([
      'γʼ ed. : γὰρ V',
      'ᾤχετʼ ed. : εἴχετο V',
    ]);
  });

  it('would be one with the variant beside it by the letters alone', () => {
    expect(variants('ἐπʼ ὀλίγου γʼ <ὠχεῖτʼ ἄρα>', R, V)).toEqual([
      'γʼ ὠχεῖτʼ ἄρα ed. : γʼ εἴχετο R : γὰρ εἴχετο V',
    ]);
  });

  it('stands against all that a witness has for the words it is on', () => {
    expect(
      variants(
        'a <x | b c> d',
        witness('A', 'a b c d'),
        witness('B', 'a b d'),
        witness('C', 'a d'),
        witness('D', 'q b c d'),
        witness('F', 'a b c e d'),
      ),
    ).toEqual(['a ed. A B C F : q D', 'x ed. : b c A D F : b B : ∅ C', '∅ ed. A B C D : e F']);
  });

  it('is supported by a witness that has its words, and near it by one that has them otherwise', () => {
    expect(
      variants(
        'a <x y | b> c',
        witness('A', 'a x y c'),
        witness('B', 'a b c'),
        witness('C', 'a x c'),
      ),
    ).toEqual(['x y ed. A : b B : x C']);
  });

  it('that adds words is not in the witnesses, and takes nothing from beside it', () => {
    expect(
      variants(
        'a <x y |> b c',
        witness('A', 'a b c'),
        witness('B', 'q b c'),
        witness('C', 'a z b c'),
      ),
    ).toEqual(['a ed. A C : q B', 'x y ed. : ∅ A B : z C']);
  });

  it('is not there in a witness that has lost any of the words it is on', () => {
    const lost: CollationText = {
      id: 'P',
      siglum: 'P',
      units: [
        ...unitsOf('p', 'q b'),
        { text: '', tokenIds: [], gap: { kind: 'object', id: 'g', type: 'gap' } },
        ...unitsOf('s', 'd'),
      ],
    };
    expect(variants('a <x | b c> d', witness('A', 'a b c d'), lost)).toEqual([
      'a ed. A : q P',
      'x ed. : b c A',
    ]);
  });

  it('gives way to words in another order that reach over it', () => {
    expect(variants('a <x | b> c', witness('A', 'a b c'), witness('B', 'b a c'))).toEqual([
      'a x ed. : a b A : b a B',
    ]);
  });
});

describe('the stretches of an edition that are conjectures', () => {
  it('are found by the source of the words, with the words each is on', () => {
    const base = unitsOf('e', 'a b c d e f');
    const from = (...pairs: [string, string][]) => new Map(pairs);
    const lemmas = new Map([
      ['k', 'one two'],
      ['m', ''],
    ]);
    const found = conjecturedIn(
      base,
      from(['e2', 'k'], ['e3', 'k'], ['e4', 'm'], ['e6', 'n']),
      lemmas,
    );
    expect(found.map(({ from, to, lemma }) => [from, to, lemma?.map((u) => u.text)])).toEqual([
      [1, 3, ['one', 'two']],
      [3, 4, []],
      [5, 6, undefined],
    ]);
    // Of a conjecture whose words stand apart it is not known what each part was put in place of.
    const apart = conjecturedIn(base, from(['e2', 'k'], ['e4', 'k']), lemmas);
    expect(apart).toEqual([
      { from: 1, to: 2 },
      { from: 3, to: 4 },
    ]);
  });
});

describe('a conjecture in a passage of several segments', () => {
  /** A text of segments, one to a line; the words between `<` and `>` are the conjecture `k`. */
  const lines = (id: string, ...of: [segment: string, words: string][]): StreamText => {
    const items: Item[] = [];
    of.forEach(([segmentId, words], n) => {
      if (n > 0) items.push({ kind: 'break', id: `${id}l${n}`, type: 'line' });
      let conjectured = false;
      words.split(' ').forEach((word, k) => {
        if (word.startsWith('<')) conjectured = true;
        items.push({
          kind: 'token',
          id: `${id}${n}.${k}`,
          form: word.replace(/[<>]/gu, ''),
          ...(k === 0 ? { segment: { segmentId } } : {}),
          ...(conjectured ? { source: { kind: 'conjecture', conjectureId: 'k' } } : {}),
        });
        if (word.endsWith('>')) conjectured = false;
      });
    });
    return { id, siglum: id, stream: { items } };
  };

  it('is a variant of its own, at a boundary between two segments as within one', () => {
    const edition = lines('E', ['1', 'a b c'], ['2', '<x y> f g']);
    const witnesses = [
      lines('A', ['1', 'a b c'], ['2', 'd f g']),
      lines('B', ['1', 'a b q'], ['2', 'd f g']),
      // The word that the conjecture is on stands at the end of the segment before.
      lines('C', ['1', 'a b c d'], ['2', 'f g']),
    ];
    const { passages } = collatePassages(edition, witnesses, { lemmas: new Map([['k', 'd']]) });
    expect(passages.map((p) => p.segments.map((s) => s.segmentId))).toEqual([['1', '2']]);
    expect(say(passages[0]!.collation)).toEqual(['c E A C : q B', 'x y E : d A B C']);
  });
});

describe('the record of a conjecture that the edition prints', () => {
  it('stands over its own words, also where they lie in a wider variant or hold its lemma', () => {
    const at = (base: CollationText, ...witnesses: CollationText[]) => {
      const collation = collate(base, witnesses);
      const [stretch] = base.conjectured!;
      const printed = base.units.slice(stretch!.from, stretch!.to);
      const attached = attachToSites(collation, base.units, [
        {
          id: 'k',
          kind: 'conjecture',
          lemma: stretch!.lemma!.map((u) => u.text).join(' '),
          reading: printed.map((u) => u.text).join(' '),
          name: 'K',
          printedTokenIds: printed.flatMap((u) => u.tokenIds),
          anchorTokenIds: ['gone', ...printed.flatMap((u) => u.tokenIds)],
        },
      ]);
      expect(attached.unplaced).toEqual([]);
      return Object.entries(attached.bySite).map(([index, list]) => {
        const site = attached.collation.sites[Number(index)]!;
        const words = base.units.slice(site.baseFrom, site.baseTo).map((u) => u.text);
        return [words.join(' '), list.map((a) => a.adopted)];
      });
    };
    expect(at(edition('a <x | b> c'), witness('A', 'a b c'), witness('B', 'b a c'))).toEqual([
      ['x', [true]],
    ]);
    expect(at(edition('a <x b | b> c'), witness('A', 'a b c'))).toEqual([['x b', [true]]]);
    // Every witness has them.
    expect(at(edition('a <x | b> c'), witness('A', 'a x c'))).toEqual([['x', [true]]]);
  });
});
