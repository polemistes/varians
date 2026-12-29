/**
 * A part of a IIIF manifest, from one canvas to another: what the import
 * window counts and shows of it, and how the choice is sent. Pure; the server
 * reads what the window sends with the same module.
 */
import type { ManifestCanvasView } from './types';

/** The canvases chosen for an import. */
export interface CanvasRange {
  /** The place of the first in the manifest, from 0. */
  from: number;
  /** The labels of the canvases from the first to the last, as the preview showed them. */
  labels: string[];
}

/** How many canvases of a part are shown at each of its ends. */
export const SHOWN_AT_EACH_END = 6;

/** The canvases shown of a part, as their places in the manifest: its first six and its last six, or all where there are no more. */
export function shownOf(from: number, to: number): number[] {
  const all = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  return all.length <= 2 * SHOWN_AT_EACH_END
    ? all
    : [...all.slice(0, SHOWN_AT_EACH_END), ...all.slice(-SHOWN_AT_EACH_END)];
}

export interface CanvasCounts {
  /** Canvases with a IIIF image service. */
  withImage: number;
  /** Canvases whose image a page of the witness already shows. */
  present: number;
  /** Pages without an image whose label a canvas has. */
  attachable: number;
}

/** What an import of these canvases finds on the witness, whose pages without an image have the labels `bare`. */
export function countCanvases(canvases: ManifestCanvasView[], bare: string[]): CanvasCounts {
  const left = new Map<string, number>();
  for (const label of bare) left.set(label, (left.get(label) ?? 0) + 1);
  const counts: CanvasCounts = { withImage: 0, present: 0, attachable: 0 };
  for (const canvas of canvases) {
    if (canvas.image) counts.withImage++;
    if (canvas.here) {
      counts.present++;
      continue;
    }
    const pages = left.get(canvas.label) ?? 0;
    if (canvas.image && pages > 0) {
      counts.attachable++;
      left.set(canvas.label, pages - 1);
    }
  }
  return counts;
}

/**
 * The part an import form asks for, in its fields `from` and `labels` (a JSON
 * list): null when it asks for no part, which is the whole manifest, and
 * `invalid` when the fields cannot be read.
 */
export function readRange(form: Pick<FormData, 'get' | 'has'>): CanvasRange | null | 'invalid' {
  if (!form.has('from') && !form.has('labels')) return null;
  const from = Number(form.get('from') || NaN);
  if (!Number.isInteger(from) || from < 0) return 'invalid';
  let labels: unknown;
  try {
    labels = JSON.parse(String(form.get('labels') ?? ''));
  } catch {
    return 'invalid';
  }
  if (!Array.isArray(labels) || labels.length === 0) return 'invalid';
  if (!labels.every((label): label is string => typeof label === 'string')) return 'invalid';
  return { from, labels };
}
