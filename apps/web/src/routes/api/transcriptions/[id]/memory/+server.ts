/**
 * The normalization memory of a transcription, which everyone who edits the
 * transcription shares.
 *   GET            the remembered pairs
 *   POST { form, norm, abbreviation } | { forget: form }: one pair, or what
 *                  is remembered for a form no more; answers with the memory
 *                  as it then is, with what others have done to it
 */
import { error, json } from '@sveltejs/kit';
import { NormalizationMemory } from '@varians/core';
import { transcriptions } from '@varians/db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { loadTranscriptionAccess } from '$lib/server/transcription-access';

const word = z.string().min(1).max(200);
const body = z.union([
  z.object({ form: word, norm: word, abbreviation: z.boolean().optional() }),
  z.object({ forget: word }),
]);

/** A memory holds the pairs of one transcription; this many is far beyond any real one. */
const MAX_PAIRS = 50_000;

export const GET: RequestHandler = async ({ locals, params }) => {
  const access = await loadTranscriptionAccess(locals.db, locals.user, params.id);
  if (!access || !access.canView) throw error(404, 'No such transcription');
  return json({ memory: access.transcription.memory });
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  const access = await loadTranscriptionAccess(locals.db, locals.user, params.id);
  if (!access || !access.canView) throw error(404, 'No such transcription');
  if (!access.canEdit) throw error(403, 'You may not edit this transcription');
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, 'form and norm, or forget, are required');
  const change = parsed.data;
  const entries = await locals.db.transaction(async (tx) => {
    // Two who work on the transcription at once must not lose each other's pairs.
    const [row] = await tx
      .select({ memory: transcriptions.memory })
      .from(transcriptions)
      .where(eq(transcriptions.id, params.id))
      .for('update');
    if (!row) throw error(404, 'No such transcription');
    const memory = new NormalizationMemory(row.memory);
    if ('forget' in change) memory.forget(change.forget);
    else memory.remember(change.form, change.norm, change.abbreviation);
    const next = memory.toJSON();
    if (next.length > MAX_PAIRS) throw error(400, 'The memory is full');
    await tx.update(transcriptions).set({ memory: next }).where(eq(transcriptions.id, params.id));
    return next;
  });
  return json({ memory: entries });
};
