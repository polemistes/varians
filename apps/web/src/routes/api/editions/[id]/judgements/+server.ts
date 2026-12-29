/**
 * The same judgement on many variants, in one transaction, by whoever may
 * judge one.
 *   POST   { judgement, variants }          judge them: what was changed, and when
 *   DELETE { judgement, at, changed }       take such an act back, as POST gave it
 * `judgement` is `reviewed`, `minor` or `notMinor`; a variant is the segment it
 * stands in and its key. What has been judged since the act is left alone by
 * the taking back, and named in its answer (`left`) with what is said of it now.
 */
import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { LONGEST_SITE_KEY, MOST_JUDGED } from '$lib/edition/judgements';
import { loadEditionAccess } from '$lib/server/edition-access';
import { areOfWork, judgeVariants, takeBackJudgement } from '$lib/server/judgements';

const judgement = z.enum(['reviewed', 'minor', 'notMinor']);
const variants = z
  .array(
    z.object({
      segmentId: z.string().min(1).max(64),
      siteKey: z.string().min(1).max(LONGEST_SITE_KEY),
    }),
  )
  .min(1)
  .max(MOST_JUDGED);
const act = z.object({ judgement, variants });
const done = z.object({ judgement, at: z.iso.datetime(), changed: variants });

async function editable(locals: App.Locals, id: string) {
  const access = await loadEditionAccess(locals.db, locals.user, id);
  if (!access || !access.canView) throw error(404, 'No such edition');
  if (!access.canEdit || !locals.user) throw error(403, 'You may not edit this edition');
  return { edition: access.edition, userId: locals.user.id };
}

export const POST: RequestHandler = async ({ locals, params, request }) => {
  const { edition, userId } = await editable(locals, params.id);
  const parsed = act.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, 'judgement and variants are required');
  if (!(await areOfWork(locals.db, edition.workId, parsed.data.variants)))
    throw error(400, 'A segment is not one of this work');
  return json(
    await judgeVariants(locals.db, edition.id, parsed.data.variants, parsed.data.judgement, userId),
  );
};

export const DELETE: RequestHandler = async ({ locals, params, request }) => {
  const { edition, userId } = await editable(locals, params.id);
  const parsed = done.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, 'judgement, at and changed are required');
  if (!(await areOfWork(locals.db, edition.workId, parsed.data.changed)))
    throw error(400, 'A segment is not one of this work');
  return json(await takeBackJudgement(locals.db, edition.id, parsed.data, userId));
};
