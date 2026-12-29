/**
 * Judgements on many variants of an edition at once: that they are
 * reviewed, that they are minor, or no longer minor, in one transaction; and
 * the taking back of such an act. An act is known by its moment, which every
 * row it writes carries: a row that carries another has been judged since,
 * and the taking back leaves it alone.
 */
import { editionSiteKinds, editionSiteReviews, segments, type Database } from '@varians/db';
import { and, eq, isNull, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type {
  ActTakenBack,
  JudgedVariant,
  Judgement,
  JudgementAct,
  VariantState,
} from '../edition/judgements.ts';

/** Rows one statement inserts: a statement takes 65535 parameters. */
const ROWS_AT_ONCE = 5000;

/** What names a variant in each of the two tables. */
const REVIEW = { segmentId: editionSiteReviews.segmentId, siteKey: editionSiteReviews.siteKey };
const MARK = { segmentId: editionSiteKinds.segmentId, siteKey: editionSiteKinds.siteKey };

/** The variants asked for, each once. */
function eachOnce(variants: readonly JudgedVariant[]): JudgedVariant[] {
  return [...new Map(variants.map((v) => [nameOf(v), v] as const)).values()];
}

const nameOf = (v: JudgedVariant) => `${v.segmentId}\u0000${v.siteKey}`;

/** Whether a row is of one of these variants. */
function among(
  table: { segmentId: AnyColumn; siteKey: AnyColumn },
  variants: readonly JudgedVariant[],
): SQL {
  const ids = sql.param(variants.map((v) => v.segmentId));
  const keys = sql.param(variants.map((v) => v.siteKey));
  return sql`(${table.segmentId}, ${table.siteKey}) in (select * from unnest(${ids}::text[], ${keys}::text[]))`;
}

/** Whether every variant stands in a segment of the work: what a judgement may be kept under. */
export async function areOfWork(
  db: Database,
  workId: string,
  variants: readonly JudgedVariant[],
): Promise<boolean> {
  const ids = [...new Set(variants.map((v) => v.segmentId))];
  const [found] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(segments)
    .where(and(eq(segments.workId, workId), sql`${segments.id} = any(${sql.param(ids)})`));
  return found!.n === ids.length;
}

/** Judge variants alike, all of them or, should anything fail, none. The kind an editor gave one stays. */
export async function judgeVariants(
  db: Database,
  editionId: string,
  asked: readonly JudgedVariant[],
  judgement: Judgement,
  userId: string,
): Promise<JudgementAct> {
  const variants = eachOnce(asked);
  const at = new Date();
  const changed = await db.transaction(async (tx) => {
    if (judgement === 'notMinor') {
      const those = and(
        eq(editionSiteKinds.editionId, editionId),
        eq(editionSiteKinds.minor, true),
        among(editionSiteKinds, variants),
      );
      // A row that says nothing else goes; one that says the kind says it still.
      const gone = await tx
        .delete(editionSiteKinds)
        .where(and(those, isNull(editionSiteKinds.kind)))
        .returning(MARK);
      const kept = await tx
        .update(editionSiteKinds)
        .set({ minor: false, setBy: userId, setAt: at })
        .where(those)
        .returning(MARK);
      return [...gone, ...kept];
    }
    const done: JudgedVariant[] = [];
    for (let i = 0; i < variants.length; i += ROWS_AT_ONCE) {
      const part = variants.slice(i, i + ROWS_AT_ONCE);
      const rows =
        judgement === 'minor'
          ? tx
              .insert(editionSiteKinds)
              .values(part.map((v) => ({ editionId, ...v, minor: true, setBy: userId, setAt: at })))
              .onConflictDoUpdate({
                target: [
                  editionSiteKinds.editionId,
                  editionSiteKinds.segmentId,
                  editionSiteKinds.siteKey,
                ],
                set: { minor: true, setBy: userId, setAt: at },
                setWhere: eq(editionSiteKinds.minor, false),
              })
              .returning(MARK)
          : tx
              .insert(editionSiteReviews)
              .values(part.map((v) => ({ editionId, ...v, reviewedBy: userId, reviewedAt: at })))
              .onConflictDoNothing()
              .returning(REVIEW);
      done.push(...(await rows));
    }
    return done;
  });
  return { judgement, at: at.toISOString(), changed };
}

/**
 * Take back an act of judging: of the variants it changed, those that are as
 * it left them are as they were before it. One that anyone has judged since
 * is left, and named with what is said of it now.
 */
export async function takeBackJudgement(
  db: Database,
  editionId: string,
  act: JudgementAct,
  userId: string,
): Promise<ActTakenBack> {
  const variants = eachOnce(act.changed);
  const at = new Date(act.at);
  return db.transaction(async (tx) => {
    const back =
      act.judgement === 'reviewed'
        ? await reviewsBack(tx, editionId, variants, at, userId)
        : act.judgement === 'minor'
          ? await minorBack(tx, editionId, variants, at, userId)
          : await notMinorBack(tx, editionId, variants, at, userId);
    const done = new Set(back.map(nameOf));
    const left = variants.filter((v) => !done.has(nameOf(v)));
    return { left: await statesOf(tx, editionId, left) };
  });
}

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** The variants an act called reviewed are so no longer. */
function reviewsBack(
  tx: Tx,
  editionId: string,
  variants: readonly JudgedVariant[],
  at: Date,
  userId: string,
): Promise<JudgedVariant[]> {
  return tx
    .delete(editionSiteReviews)
    .where(
      and(
        eq(editionSiteReviews.editionId, editionId),
        eq(editionSiteReviews.reviewedBy, userId),
        eq(editionSiteReviews.reviewedAt, at),
        among(editionSiteReviews, variants),
      ),
    )
    .returning(REVIEW);
}

/** The variants an act called minor are so no longer; where nothing else is said of one, its row goes. */
async function minorBack(
  tx: Tx,
  editionId: string,
  variants: readonly JudgedVariant[],
  at: Date,
  userId: string,
): Promise<JudgedVariant[]> {
  const those = and(ofAct(editionId, variants, at, userId), eq(editionSiteKinds.minor, true));
  const gone = await tx
    .delete(editionSiteKinds)
    .where(and(those, isNull(editionSiteKinds.kind)))
    .returning(MARK);
  const kept = await tx
    .update(editionSiteKinds)
    .set({ minor: false, setBy: userId, setAt: new Date() })
    .where(those)
    .returning(MARK);
  return [...gone, ...kept];
}

/** The variants an act called minor no longer are so again: those whose rows it kept, and those whose rows it took away and that have none since. */
async function notMinorBack(
  tx: Tx,
  editionId: string,
  variants: readonly JudgedVariant[],
  at: Date,
  userId: string,
): Promise<JudgedVariant[]> {
  const back = await tx
    .update(editionSiteKinds)
    .set({ minor: true, setBy: userId, setAt: new Date() })
    .where(and(ofAct(editionId, variants, at, userId), eq(editionSiteKinds.minor, false)))
    .returning(MARK);
  const done = new Set(back.map(nameOf));
  const others = variants.filter((v) => !done.has(nameOf(v)));
  for (let i = 0; i < others.length; i += ROWS_AT_ONCE)
    back.push(
      ...(await tx
        .insert(editionSiteKinds)
        .values(
          others
            .slice(i, i + ROWS_AT_ONCE)
            .map((v) => ({ editionId, ...v, minor: true, setBy: userId })),
        )
        .onConflictDoNothing()
        .returning(MARK)),
    );
  return back;
}

/** The marks of some variants that are as an act left them. */
function ofAct(
  editionId: string,
  variants: readonly JudgedVariant[],
  at: Date,
  userId: string,
): SQL | undefined {
  return and(
    eq(editionSiteKinds.editionId, editionId),
    eq(editionSiteKinds.setBy, userId),
    eq(editionSiteKinds.setAt, at),
    among(editionSiteKinds, variants),
  );
}

/** What is said now of some variants. */
async function statesOf(
  db: Tx,
  editionId: string,
  variants: readonly JudgedVariant[],
): Promise<VariantState[]> {
  if (variants.length === 0) return [];
  const [reviews, kinds] = await Promise.all([
    db
      .select(REVIEW)
      .from(editionSiteReviews)
      .where(and(eq(editionSiteReviews.editionId, editionId), among(editionSiteReviews, variants))),
    db
      .select(MARK)
      .from(editionSiteKinds)
      .where(
        and(
          eq(editionSiteKinds.editionId, editionId),
          eq(editionSiteKinds.minor, true),
          among(editionSiteKinds, variants),
        ),
      ),
  ]);
  const reviewed = new Set(reviews.map(nameOf));
  const minor = new Set(kinds.map(nameOf));
  return variants.map((v) => ({
    ...v,
    reviewed: reviewed.has(nameOf(v)),
    minor: minor.has(nameOf(v)),
  }));
}
