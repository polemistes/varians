/**
 * Steps of the undo history that are more than typing.
 *
 * A change made to the whole stream at once (a reading adopted, lines moved,
 * a language set) is one step, taken back and made again as it was. Its maker
 * may name it, and is told the name when it is undone and made again, so that
 * what goes with it besides the text can follow.
 *
 * What someone else changes while the text is open is no step of this
 * history: the text takes it in. A step is then taken back only where the
 * words it changed are as it left them; where another has changed them since,
 * it is passed over, so that an undo never undoes another's work. Pure.
 */
import { applyOps, touchedIds, type Id, type Op, type Stream } from '@varians/core';

/** A step that was named, as it is made (again) or taken back. */
export interface Step {
  name: string;
  undone: boolean;
}

/** An edit as the history holds it: the operations to apply now, and those that undo them, which are the ones first made. */
interface Kept {
  ops: Op[];
  reverse: Op[];
}

/**
 * Whether the history may apply an edit: what it touches was changed by
 * nobody else, or stands as this editor left it all the same. `elsewhere` are
 * the items others have changed.
 */
export function mayApply(stream: Stream, edit: Kept, elsewhere: ReadonlySet<Id>): boolean {
  if (elsewhere.size === 0) return true;
  const touched = new Set([...edit.ops, ...edit.reverse].flatMap(touchedIds));
  if (![...touched].some((id) => elsewhere.has(id))) return true;
  try {
    // Taken back and made again, the text is what it is now, unless another has changed what it would overwrite.
    const back = applyOps(stream, edit.ops).stream;
    const again = applyOps(back, anchored(edit.reverse, back)).stream;
    const now = byId(stream, touched);
    const then = byId(again, touched);
    return [...touched].every((id) => same(now.get(id), then.get(id)));
  } catch {
    return false;
  }
}

/** The operations with an insertion whose neighbour is gone put at the start: only what is inserted is asked about, not where. */
function anchored(ops: Op[], stream: Stream): Op[] {
  const present = new Set(stream.items.map((item) => item.id));
  for (const op of ops)
    if (op.t === 'insert' || op.t === 'replace') for (const item of op.items) present.add(item.id);
  return ops.map((op) =>
    op.t === 'insert' && op.after !== null && !present.has(op.after) ? { ...op, after: null } : op,
  );
}

function byId(stream: Stream, ids: ReadonlySet<Id>): Map<Id, unknown> {
  return new Map(stream.items.filter((item) => ids.has(item.id)).map((item) => [item.id, item]));
}

/** Two items alike in every field; one that is absent is as one that is undefined or null. */
function same(a: unknown, b: unknown): boolean {
  if ((a ?? null) === (b ?? null)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((key) => same(x[key], y[key]));
}
