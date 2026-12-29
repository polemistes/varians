/**
 * The source of an edition's words while they are typed: what the editor
 * types over a witness's word is the editor's own. Pure.
 */
import type { Id, Op, Stream } from '@varians/core';

/**
 * Words the editor typed over become the editor's: a change of letters in a
 * word taken from a witness or a conjecture makes its source the editor, so
 * that the edition never credits a witness with an emendation. Splitting and
 * joining keep the letters, and with them the source. Returns the extra
 * operations that go with the editor's own, and are undone with them.
 */
export function claimTypedWords(before: Stream, ops: Op[]): Op[] {
  const byId = new Map(before.items.map((item) => [item.id, item] as const));
  const claimed = new Set<Id>();
  const out: Op[] = [];
  for (const op of ops) {
    if (op.t !== 'set' || claimed.has(op.id) || 'source' in op.fields) continue;
    const item = byId.get(op.id);
    if (!item || item.kind !== 'token' || !item.source || item.source.kind === 'editor') continue;
    const form = op.fields.form;
    const norm = op.fields.norm;
    const lettersChanged =
      (typeof form === 'string' && form !== item.form) ||
      (typeof norm === 'string' && norm !== (item.norm ?? item.form));
    if (!lettersChanged) continue;
    claimed.add(op.id);
    out.push({ t: 'set', id: op.id, fields: { source: { kind: 'editor' } } });
  }
  return out;
}
