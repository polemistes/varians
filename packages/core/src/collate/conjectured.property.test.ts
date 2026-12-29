import { describe, expect, it } from 'vitest';
import {
  RUNS,
  Rng,
  assume,
  randomTexts,
  runProperty,
  shrinkTexts,
  showTexts,
  unitsOf,
  type Property,
  type TextsCase,
} from '../testing/random.ts';
import { collate, type Collation, type CollationText, type Site } from './collate.ts';
import type { Conjectured } from './conjectured.ts';

/** A text case in which the edition prints a conjecture in place of its words [from, to). */
interface ConjectureCase extends TextsCase {
  from: number;
  to: number;
  words: string[];
}

const FRESH = ['qoph', 'zeta', 'omega', 'psi', 'xi'];

/** Conjectures of words no witness has (`fresh`), or of any: of the pool, or the lemma changed a little. */
function generate(options: Parameters<typeof randomTexts>[2], fresh: boolean) {
  return (rng: Rng, size: number): ConjectureCase => {
    const c = randomTexts(rng, size, { witnesses: [1, 4], length: 3 + size, ...options });
    const from = rng.int(c.base.length + 1);
    const to = Math.min(c.base.length, from + rng.pick([0, 1, 1, 1, 2, 3]));
    const count = rng.between(1, 3);
    const words = Array.from({ length: count }, () => rng.pick(FRESH));
    if (!fresh)
      for (let k = 0; k < count; k++)
        if (rng.chance(0.7)) words[k] = rng.pick(c.base.filter((w) => w !== null)) ?? words[k]!;
    // A witness without any word is without the whole, which is a variant over it all.
    c.witnesses = c.witnesses.map((w) => (w.words.length ? w : { ...w, words: ['τε'] }));
    // Some witness may have the conjecture's words.
    if (!fresh && rng.chance(0.4))
      rng.pick(c.witnesses).words = [...c.base.slice(0, from), ...words, ...c.base.slice(to)];
    return { ...c, from, to, words };
  };
}

function* shrink(c: ConjectureCase): Generator<ConjectureCase> {
  for (const smaller of shrinkTexts({ base: c.base, witnesses: c.witnesses }))
    if (smaller.base.length === c.base.length && smaller.witnesses.every((w) => w.words.length))
      yield { ...c, ...smaller };
  for (let k = 0; k < c.base.length; k++) {
    const base = c.base.filter((_, i) => i !== k);
    if (k < c.from) yield { ...c, base, from: c.from - 1, to: c.to - 1 };
    else if (k >= c.to) yield { ...c, base };
    else yield { ...c, base, to: c.to - 1 };
  }
  if (c.words.length > 1) yield { ...c, words: c.words.slice(1) };
}

const show = (c: ConjectureCase) =>
  `${showTexts(c)}\nconjecture on [${c.from},${c.to}): ${c.words.join(' ')}`;

const property = (
  options: Parameters<typeof randomTexts>[2],
  fresh: boolean,
  check: (c: ConjectureCase) => void,
): Property<ConjectureCase> => ({ generate: generate(options, fresh), show, shrink, check });

function witnessesOf(c: ConjectureCase): CollationText[] {
  return c.witnesses.map((w, k) => ({
    id: `W${k + 1}`,
    siglum: w.siglum,
    units: unitsOf(`W${k + 1}`, w.words),
    ...(w.present ? { present: true } : {}),
  }));
}

function edition(c: ConjectureCase, words: readonly (string | null)[]): CollationText {
  const lemma = unitsOf('L', c.base.slice(c.from, c.to));
  const units = unitsOf('B', [...c.base.slice(0, c.from), ...words, ...c.base.slice(c.to)]);
  const conjectured: Conjectured[] = [{ from: c.from, to: c.from + words.length, lemma }];
  return { id: 'B', siglum: 'ed.', units, ...(words.length ? { conjectured } : {}) };
}

const printed = (c: ConjectureCase, order?: readonly number[]) => {
  const witnesses = witnessesOf(c);
  return collate(edition(c, c.words), order ? order.map((k) => witnesses[k]!) : witnesses);
};

function describeSites(collation: Collation): string {
  return collation.sites
    .map(
      (s) =>
        `base[${s.baseFrom},${s.baseTo}): ` +
        s.readings.map((r) => `${r.base ? '*' : ''}"${r.text}" ${r.sigla.join('')}`).join(' | '),
    )
    .join('\n');
}

const KINDS: [name: string, options: Parameters<typeof randomTexts>[2]][] = [
  ['witnesses close to the base', {}],
  ['witnesses drawn freely', { free: true }],
  ['with gaps', { gaps: true }],
];

/** A place as one can compare it over two collations: its extent and who reads what there. */
const placeOf = (site: Site, moved: (site: Site) => [from: number, to: number]) =>
  `[${moved(site).join()}) ` +
  site.readings
    .map((r) => `${r.base ? '*' : ''}${r.fold}: ${r.textIds.join(' ')}`)
    .sort()
    .join(' | ');

/** A place reaches over an end of a stretch. */
const crosses = (s: Site, from: number, to: number) =>
  (s.baseFrom < from && from < s.baseTo) || (s.baseFrom < to && to < s.baseTo);

/** Whether a witness has something of its own at a point between two words of the edition. */
function addsAt(collation: Collation, point: number): boolean {
  let slot = 0;
  for (const column of collation.columns) {
    if (column.cells.has('B')) slot++;
    else if (slot === point) return true;
  }
  return false;
}

describe('a conjecture that the edition prints (random)', { timeout: 60_000 }, () => {
  for (const [name, options] of KINDS) {
    it(`leaves the variants beside it what they were (${name})`, () => {
      runProperty(
        `conjectures: the variants beside one are what they were (${name})`,
        property(options, true, (c) => {
          assume(
            c.base.slice(c.from, c.to).every((w) => w !== null),
            'the lemma has a gap',
          );
          // Before: the edition prints the lemma, told apart from what stands beside it.
          const before = collate(edition(c, c.base.slice(c.from, c.to)), witnessesOf(c));
          const reaches = before.sites.some((s) => crosses(s, c.from, c.to));
          assume(!reaches, 'a variant reached over an end of the lemma');
          // Words added there are the conjecture's or beside it, where a wider variant had taken them in.
          assume(
            !addsAt(before, c.from) && !addsAt(before, c.to),
            'words are added at an end of the lemma',
          );
          const after = printed(c);
          const more = c.words.length - (c.to - c.from);
          const moved = (s: Site): [number, number] => {
            const point = s.baseFrom === s.baseTo;
            const by = (b: number, end: boolean) =>
              b > c.to || (b === c.to && (!end || (point && c.from < c.to))) ? b + more : b;
            return [by(s.baseFrom, point), by(s.baseTo, true)];
          };
          const same = (s: Site): [number, number] => [s.baseFrom, s.baseTo];
          const end = c.from + c.words.length;
          // At the very place of a conjecture that adds words the edition had nothing.
          const isBeside = (s: Site, to: number) =>
            (s.baseTo <= c.from || s.baseFrom >= to) &&
            (c.from < c.to ||
              s.baseFrom < s.baseTo ||
              (s.baseFrom !== c.from && s.baseFrom !== to));
          const places = (collation: Collation, to: number, move: typeof same) =>
            collation.sites.filter((s) => isBeside(s, to)).map((s) => placeOf(s, move));
          const where = `before:\n${describeSites(before)}\nafter:\n${describeSites(after)}`;
          const now = places(after, end, same);
          const then = places(before, c.to, moved);
          expect(now.sort(), where).toEqual(then.sort());
        }),
      );
    });

    it(`is one variant over its own words, or lies in one that reached over the ends of its lemma (${name})`, () => {
      runProperty(
        `conjectures: over its own words (${name})`,
        property(options, true, (c) => {
          assume(
            c.base.slice(c.from, c.to).every((w) => w !== null),
            'the lemma has a gap',
          );
          const before = collate(edition(c, c.base.slice(c.from, c.to)), witnessesOf(c));
          const after = printed(c);
          const end = c.from + c.words.length;
          const where = `before:\n${describeSites(before)}\nafter:\n${describeSites(after)}`;
          for (const site of after.sites) {
            if (site.baseTo <= c.from || site.baseFrom >= end) continue;
            const whole = site.baseFrom <= c.from && end <= site.baseTo;
            expect(whole, `a variant over a part of it\n${where}`).toBe(true);
            if (site.baseFrom === c.from && site.baseTo === end) continue;
            const reached = before.sites.some((s) => crosses(s, c.from, c.to));
            expect(reached, `run together with what stands beside it\n${where}`).toBe(true);
          }
          // Nobody has its words: every witness that is there stands against it.
          const own = after.sites.find((s) => s.baseFrom === c.from && s.baseTo === end);
          if (own) expect(own.readings.find((r) => r.base)!.textIds, where).toEqual(['B']);
        }),
      );
    });

    it(`is no variant for a witness that has the words of the edition (${name})`, () => {
      runProperty(
        `conjectures: a witness equal to the edition (${name})`,
        property(options, false, (c) => {
          const base = [...c.base.slice(0, c.from), ...c.words, ...c.base.slice(c.to)];
          const copy = { siglum: 'E', words: base.map((w, k) => w ?? `w${k}`), present: true };
          const filled = c.base.map(
            (w, k) => w ?? `w${k < c.from ? k : k + c.words.length - (c.to - c.from)}`,
          );
          const collation = printed({ ...c, base: filled, witnesses: [...c.witnesses, copy] });
          const id = `W${c.witnesses.length + 1}`;
          for (const site of collation.sites)
            for (const reading of site.readings)
              if (reading.textIds.includes(id))
                expect(reading.base, describeSites(collation)).toBe(true);
        }),
      );
    });

    it(`gives every word of a witness in one reading, or where all agree (${name})`, () => {
      runProperty(
        `conjectures: every word is accounted for (${name})`,
        property(options, false, (c) => {
          const collation = printed(c);
          const agreed = new Map<string, Set<number>>();
          for (const at of collation.anchors)
            for (const [id, cell] of collation.columns[at]!.cells)
              agreed.set(id, (agreed.get(id) ?? new Set()).add(cell.unitIndex));
          // A witness that has lost something is not there in some places, and its words beside a loss are not reported.
          for (const text of witnessesOf(c)) {
            if (collation.absent.includes(text.id) || text.units.some((u) => u.gap)) continue;
            text.units.forEach((unit, k) => {
              const having = collation.sites.flatMap((s) =>
                s.readings.filter((r) =>
                  r.units[text.id]?.some((u) => u.tokenIds[0] === unit.tokenIds[0]),
                ),
              );
              const said = `${text.id} "${unit.text}"\n${describeSites(collation)}`;
              expect(having.length > 0 || agreed.get(text.id)?.has(k), said).toBe(true);
              expect(having.filter((r) => !r.base).length, said).toBeLessThanOrEqual(1);
            });
          }
          // Two readings in words that share a word of the edition lie one within the other.
          for (const a of collation.sites)
            for (const b of collation.sites) {
              if (a.index >= b.index || a.baseFrom === a.baseTo || b.baseFrom === b.baseTo)
                continue;
              if (a.baseTo <= b.baseFrom || b.baseTo <= a.baseFrom) continue;
              const within =
                (a.baseFrom >= b.baseFrom && a.baseTo <= b.baseTo) ||
                (b.baseFrom >= a.baseFrom && b.baseTo <= a.baseTo);
              const wordless = [a, b].some((s) => s.readings.every((r) => r.base || r.text === ''));
              expect(within || wordless, describeSites(collation)).toBe(true);
            }
        }),
      );
    });

    it(`is the same in whatever order the witnesses come (${name})`, () => {
      const make = generate({ witnesses: [2, 4], ...options }, false);
      for (let seed = 1; seed <= RUNS; seed++) {
        const c = make(new Rng(seed), 1 + (seed % 8));
        const back = c.witnesses.map((_, k) => c.witnesses.length - 1 - k);
        const places = (collation: Collation) =>
          collation.sites.map((site) =>
            placeOf(
              {
                ...site,
                readings: site.readings.map((r) => ({ ...r, textIds: [...r.textIds].sort() })),
              },
              (s) => [s.baseFrom, s.baseTo],
            ),
          );
        expect(places(printed(c, back)), `seed ${seed}\n${show(c)}`).toEqual(places(printed(c)));
      }
    });
  }
});

/** A text case in which the edition prints several conjectures: each a stretch of its words, and what stands for it. */
interface SeveralCase extends TextsCase {
  printed: { from: number; to: number; words: string[] }[];
}

describe('several conjectures that the edition prints (random)', { timeout: 60_000 }, () => {
  const make = (options: Parameters<typeof randomTexts>[2]) => (rng: Rng, size: number) => {
    const c = randomTexts(rng, size, { witnesses: [1, 4], length: 4 + size, ...options });
    c.base = c.base.map((w, k) => w ?? `w${k}`);
    c.witnesses = c.witnesses.map((w) => (w.words.length ? w : { ...w, words: ['τε'] }));
    const printed: SeveralCase['printed'] = [];
    // They may stand side by side, with no word between them.
    for (let at = rng.int(3); at <= c.base.length && printed.length < 3; ) {
      const to = Math.min(c.base.length, at + rng.int(3));
      const pool = rng.chance(0.5) ? FRESH : c.base.map((w) => w!);
      const words = Array.from({ length: rng.between(1, 2) }, () => rng.pick(pool));
      printed.push({ from: at, to, words });
      at = to + (to === at ? 1 : 0) + rng.int(3);
    }
    return { ...c, printed };
  };
  const showAll = (c: SeveralCase) =>
    `${showTexts(c)}\n${c.printed.map((p) => `[${p.from},${p.to}): ${p.words.join(' ')}`).join('\n')}`;
  const reads = (c: SeveralCase) => {
    const words: string[] = [];
    const conjectured: Conjectured[] = [];
    let at = 0;
    for (const { from, to, words: own } of c.printed) {
      words.push(...c.base.slice(at, from).map((w) => w!));
      const lemma = unitsOf(`L${from}`, c.base.slice(from, to));
      conjectured.push({ from: words.length, to: words.length + own.length, lemma });
      words.push(...own);
      at = to;
    }
    words.push(...c.base.slice(at).map((w) => w!));
    return { words, conjectured };
  };

  for (const [name, options] of KINDS) {
    it(`give every word one reading, and a witness equal to the edition none of its own, in any order (${name})`, () => {
      runProperty<SeveralCase>(`conjectures: several (${name})`, {
        generate: make(options),
        show: showAll,
        *shrink(c) {
          for (const smaller of shrinkTexts({ base: c.base, witnesses: c.witnesses }))
            if (
              smaller.base.length === c.base.length &&
              smaller.witnesses.every((w) => w.words.length)
            )
              yield { ...c, ...smaller };
          for (let k = 0; k < c.printed.length; k++)
            if (c.printed.length > 1) yield { ...c, printed: c.printed.filter((_, i) => i !== k) };
        },
        check(c) {
          const { words, conjectured } = reads(c);
          const base: CollationText = {
            id: 'B',
            siglum: 'ed.',
            units: unitsOf('B', words),
            conjectured,
          };
          const equal: CollationText = { id: 'E', siglum: 'E', units: unitsOf('E', words) };
          const witnesses = [
            ...c.witnesses.map((w, k) => ({
              id: `W${k + 1}`,
              siglum: w.siglum,
              units: unitsOf(`W${k + 1}`, w.words),
              present: true,
            })),
            equal,
          ];
          const collation = collate(base, witnesses);
          const where = describeSites(collation);
          for (const site of collation.sites) {
            for (const reading of site.readings)
              if (reading.textIds.includes('E')) expect(reading.base, where).toBe(true);
            // None lies over the end of a conjecture's words but one that has all of them, where no witness has any.
            for (const { from, to } of conjectured) {
              if (words.slice(from, to).some((word) => !FRESH.includes(word))) continue;
              if (site.baseTo <= from || site.baseFrom >= to) continue;
              const within = from <= site.baseFrom && site.baseTo <= to;
              expect(within || (site.baseFrom <= from && to <= site.baseTo), where).toBe(true);
            }
          }
          const agreed = new Map<string, Set<number>>();
          for (const at of collation.anchors)
            for (const [id, cell] of collation.columns[at]!.cells)
              agreed.set(id, (agreed.get(id) ?? new Set()).add(cell.unitIndex));
          for (const text of witnesses) {
            if (text.units.some((u) => u.gap)) continue;
            text.units.forEach((unit, k) => {
              const having = collation.sites.flatMap((s) =>
                s.readings.filter((r) =>
                  r.units[text.id]?.some((u) => u.tokenIds[0] === unit.tokenIds[0]),
                ),
              );
              const said = `${text.id} "${unit.text}"\n${where}`;
              expect(having.length > 0 || agreed.get(text.id)?.has(k), said).toBe(true);
              expect(having.filter((r) => !r.base).length, said).toBeLessThanOrEqual(1);
            });
          }
          const places = (of: Collation) =>
            of.sites.map((s) =>
              placeOf(
                {
                  ...s,
                  readings: s.readings.map((r) => ({ ...r, textIds: [...r.textIds].sort() })),
                },
                (x) => [x.baseFrom, x.baseTo],
              ),
            );
          expect(places(collate(base, [...witnesses].reverse())), where).toEqual(places(collation));
        },
      });
    });
  }
});
