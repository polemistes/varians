/** Judging many variants at once, and taking the act back: whole, and nothing that has been judged since. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SCHEME_PRESETS, newId } from '@varians/core';
import {
  createDatabase,
  editionCollaborators,
  editionSiteKinds,
  editionSiteReviews,
  editions,
  referenceSchemes,
  users,
  works,
  type Database,
} from '@varians/db';
import { eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import type { ActTakenBack, JudgedVariant, JudgementAct } from '../edition/judgements.ts';
import { DELETE, POST } from '../../routes/api/editions/[id]/judgements/+server';
import { setSiteMark } from './collation.ts';
import { reviewSite } from './conjectures.ts';
import { DEFAULT_CONVENTIONS } from './seed/sample.ts';
import { resolveLabels, schemeOfWork } from './segments.ts';

const url = process.env.DATABASE_URL_TEST ?? 'postgres://varians@127.0.0.1:54329/varians_test';
let db: Database;
let pool: pg.Pool;
const [ownerId, helperId, strangerId] = [newId(), newId(), newId()];
const [schemeId, workId, otherWorkId, editionId] = [newId(), newId(), newId(), newId()];
let variants: JudgedVariant[] = [];
/** A segment of another work. */
let elsewhere = '';

beforeAll(async () => {
  ({ db, pool } = createDatabase(url));
  await db.insert(users).values(
    [ownerId, helperId, strangerId].map((id) => ({
      id,
      email: `${id}@test`,
      name: 'Editor',
      passwordHash: 'x',
    })),
  );
  await db.insert(referenceSchemes).values({
    id: schemeId,
    name: 'Verse',
    levels: SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!.scheme.levels,
    createdBy: ownerId,
  });
  await db.insert(works).values(
    [workId, otherWorkId].map((id) => ({
      id,
      slug: `judged-${id}`,
      title: 'Judged',
      schemeId,
      createdBy: ownerId,
    })),
  );
  const labels = Array.from({ length: 40 }, (_, k) => String(k + 1));
  const found = await resolveLabels(db, await schemeOfWork(db, workId), labels);
  // Three variants in each segment.
  variants = labels.flatMap((label) =>
    ['a', 'b', 'c'].map((key) => ({ segmentId: found.get(label)!.id, siteKey: `${label}${key}` })),
  );
  elsewhere = (await resolveLabels(db, await schemeOfWork(db, otherWorkId), ['1'])).get('1')!.id;
  await db.insert(editions).values({
    id: editionId,
    workId,
    slug: `judged-${editionId}`,
    title: 'Judged',
    ownerId,
    conventions: DEFAULT_CONVENTIONS,
  });
  await db.insert(editionCollaborators).values({ editionId, userId: helperId });
});

afterAll(async () => {
  await db.delete(works).where(inArray(works.id, [workId, otherWorkId]));
  await db.delete(referenceSchemes).where(eq(referenceSchemes.id, schemeId));
  await db.delete(users).where(inArray(users.id, [ownerId, helperId, strangerId]));
  await pool.end();
});

beforeEach(async () => {
  await db.delete(editionSiteKinds).where(eq(editionSiteKinds.editionId, editionId));
  await db.delete(editionSiteReviews).where(eq(editionSiteReviews.editionId, editionId));
});

type Handler = typeof POST;

/** Ask the address as somebody: what it answers, or the status it refuses with. */
async function ask<T>(handler: Handler, userId: string | null, body: unknown): Promise<T | number> {
  const event = {
    locals: { db, user: userId ? { id: userId, role: 'member' } : null },
    params: { id: editionId },
    request: new Request('http://test/', { method: 'POST', body: JSON.stringify(body) }),
  };
  try {
    return (await (await handler(event as never)).json()) as T;
  } catch (refused) {
    return (refused as { status: number }).status;
  }
}
const judge = async (body: object, by: string | null = ownerId) =>
  (await ask<JudgementAct>(POST, by, body)) as JudgementAct;
const takeBack = async (act: JudgementAct, by = ownerId) =>
  (await ask<ActTakenBack>(DELETE, by, act)) as ActTakenBack;

const names = (list: readonly JudgedVariant[]) => list.map((v) => v.siteKey).sort();
const minors = async () =>
  names(
    (
      await db.select().from(editionSiteKinds).where(eq(editionSiteKinds.editionId, editionId))
    ).filter((row) => row.minor),
  );
const reviewed = async () =>
  names(
    await db.select().from(editionSiteReviews).where(eq(editionSiteReviews.editionId, editionId)),
  );
const rowsOf = () =>
  db.select().from(editionSiteKinds).where(eq(editionSiteKinds.editionId, editionId));

describe('judging many variants at once', () => {
  it('marks them minor, says which were not so before, and keeps the kind an editor gave', async () => {
    const [first, second, third] = variants;
    await setSiteMark(
      db,
      editionId,
      first!.segmentId,
      first!.siteKey,
      { kind: 'interpretative' },
      helperId,
    );
    await setSiteMark(db, editionId, second!.segmentId, second!.siteKey, { minor: true }, helperId);
    // One named twice is one.
    const act = await judge({ judgement: 'minor', variants: [...variants, third] });
    expect(names(act.changed)).toEqual(names(variants.filter((v) => v !== second)));
    expect(await minors()).toEqual(names(variants));
    const rows = await rowsOf();
    expect(rows.find((r) => r.siteKey === first!.siteKey)?.kind).toBe('interpretative');
    expect(rows.find((r) => r.siteKey === second!.siteKey)?.setBy).toBe(helperId);

    // Taken back: the one that was minor before is so still, and the kind stays without a word on the grade.
    expect(await takeBack(act)).toEqual({ left: [] });
    expect((await rowsOf()).map((r) => [r.siteKey, r.kind, r.minor]).sort()).toEqual(
      [
        [first!.siteKey, 'interpretative', false],
        [second!.siteKey, null, true],
      ].sort(),
    );
  });

  it('takes the mark back from many, and that act too is taken back whole', async () => {
    const [first] = variants;
    const mark = { kind: 'textual' as const, minor: true };
    await setSiteMark(db, editionId, first!.segmentId, first!.siteKey, mark, helperId);
    await judge({ judgement: 'minor', variants });
    const act = await judge({ judgement: 'notMinor', variants });
    expect(names(act.changed)).toEqual(names(variants));
    expect(await minors()).toEqual([]);
    // The kind is still said, and nothing is kept of the others.
    expect((await rowsOf()).map((r) => [r.siteKey, r.kind])).toEqual([[first!.siteKey, 'textual']]);
    expect(await takeBack(act)).toEqual({ left: [] });
    expect(await minors()).toEqual(names(variants));
    expect((await rowsOf()).find((r) => r.siteKey === first!.siteKey)?.kind).toBe('textual');
  });

  it('keeps the text at many, and leaves reviewed what was so before when it is taken back', async () => {
    const [first] = variants;
    await reviewSite(db, editionId, first!.segmentId, first!.siteKey, helperId);
    const act = await judge({ judgement: 'reviewed', variants });
    expect(act.changed).toHaveLength(variants.length - 1);
    expect(await reviewed()).toEqual(names(variants));
    expect(await takeBack(act)).toEqual({ left: [] });
    expect(await reviewed()).toEqual([first!.siteKey]);
  });

  it('leaves alone, when it is taken back, what another has judged since, and says what that is', async () => {
    const [first, second, third, fourth] = variants as [
      JudgedVariant,
      JudgedVariant,
      JudgedVariant,
      JudgedVariant,
    ];
    const kept = await judge({ judgement: 'reviewed', variants });
    await reviewSite(db, editionId, first.segmentId, first.siteKey, helperId);
    expect((await takeBack(kept)).left).toEqual([{ ...first, reviewed: true, minor: false }]);
    expect(await reviewed()).toEqual([first.siteKey]);

    const marked = await judge({ judgement: 'minor', variants });
    // Another says it is no minor one, and of the third that it is.
    await setSiteMark(
      db,
      editionId,
      second.segmentId,
      second.siteKey,
      { minor: false, kind: 'textual' },
      helperId,
    );
    await setSiteMark(db, editionId, third.segmentId, third.siteKey, { minor: true }, helperId);
    const { left } = await takeBack(marked);
    expect(left.sort((a, b) => (a.siteKey < b.siteKey ? -1 : 1))).toEqual([
      { ...second, reviewed: false, minor: false },
      { ...third, reviewed: false, minor: true },
    ]);
    expect(await minors()).toEqual([third.siteKey]);

    // Taking a mark away is taken back in the same way.
    await judge({ judgement: 'minor', variants });
    const cleared = await judge({ judgement: 'notMinor', variants });
    const kind = { kind: 'textual' as const };
    await setSiteMark(db, editionId, fourth.segmentId, fourth.siteKey, kind, helperId);
    expect((await takeBack(cleared)).left).toEqual([{ ...fourth, reviewed: false, minor: false }]);
    expect(await minors()).toEqual(names(variants.filter((v) => v !== fourth)));
    // Taken back twice, it changes nothing more.
    const before = await rowsOf();
    expect((await takeBack(cleared)).left).toHaveLength(variants.length);
    expect(await rowsOf()).toEqual(before);
  });

  it('is for those who may judge one, of variants of the edition’s work, all or none', async () => {
    const body = { judgement: 'minor', variants };
    expect(await judge(body, null)).toBe(404);
    expect(await judge(body, strangerId)).toBe(404);
    expect(await judge({ judgement: 'minor', variants: [] })).toBe(400);
    expect(await judge({ judgement: 'other', variants })).toBe(400);
    const foreign = [...variants, { segmentId: elsewhere, siteKey: 'x' }];
    expect(await judge({ judgement: 'minor', variants: foreign })).toBe(400);
    expect(await minors()).toEqual([]);
    const act = await judge(body, helperId);
    expect(act.changed).toHaveLength(variants.length);
    // An act is taken back by the one who made it.
    expect((await takeBack(act, ownerId)).left).toHaveLength(variants.length);
    expect(await minors()).toEqual(names(variants));
    expect(await takeBack(act, helperId)).toEqual({ left: [] });
    expect(await minors()).toEqual([]);
  });

  it('takes more than one statement holds', async () => {
    const many = Array.from({ length: 5200 }, (_, k) => ({
      segmentId: variants[k % variants.length]!.segmentId,
      siteKey: `many ${k}`,
    }));
    const act = await judge({ judgement: 'minor', variants: many });
    expect(act.changed).toHaveLength(many.length);
    expect(await takeBack(act)).toEqual({ left: [] });
    expect(await rowsOf()).toEqual([]);
  }, 20_000);
});
