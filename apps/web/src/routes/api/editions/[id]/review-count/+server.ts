/**
 * GET /api/editions/[id]/review-count  { toReview, variants }
 * For the Publish… window: how many variants the draft has and how many are
 * left to review, as the editor counts them. Asked for apart from the
 * changes, since a long edition may first have to be collated.
 */
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { loadEditionAccess } from '$lib/server/edition-access';
import { reviewCount } from '$lib/server/reader';

export const GET: RequestHandler = async ({ locals, params }) => {
  const access = await loadEditionAccess(locals.db, locals.user, params.id);
  if (!access || !access.canView) throw error(404, 'No such edition');
  if (!access.canEdit && !access.canPublish) throw error(403, 'You may not edit this edition');
  return json(await reviewCount(locals.db, access.edition.id));
};
