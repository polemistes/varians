/** The judging of the variants ticked, as the tab Variants does it, against a server that answers what it is told to. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JudgedVariant } from '$lib/edition/judgements';
import type { VariantEntry } from '$lib/edition/variant-list';
import { editor } from '$lib/strings/editor';
import { VariantsList, type Judged } from './variants-list.svelte';

const s = editor.variants;

function entry(key: string, more: { reviewed?: boolean; minor?: true } = {}): VariantEntry {
  const site = {
    index: 0,
    baseFrom: 0,
    baseTo: 1,
    tokens: [key],
    key,
    segments: ['s1'],
    needs: true,
    ...(more.minor ? { minor: more.minor } : {}),
  };
  const outline = {
    segmentId: 's1',
    segments: [{ segmentId: 's1', printed: true }],
    sites: [site],
    drift: [],
  };
  return {
    id: `s1 ${key}`,
    ref: { segmentId: 's1', site, outline },
    label: '1',
    readings: [],
    reviewed: more.reviewed === true,
    toReview: !more.reviewed && !more.minor,
  };
}
const at = '2026-12-29T10:00:00.000Z';
const variant = (siteKey: string): JudgedVariant => ({ segmentId: 's1', siteKey });

let asked: { method: string; body: Record<string, unknown> }[] = [];
let answer: (body: Record<string, unknown>) => unknown;
let told: Judged[][] = [];
let list: VariantsList;

beforeEach(() => {
  asked = [];
  told = [];
  answer = (body) => ({ judgement: body.judgement, at, changed: body.variants });
  vi.stubGlobal('fetch', async (_url: string, init: { method: string; body: string }) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    asked.push({ method: init.method, body });
    const said = answer(body);
    return { ok: said !== null, statusText: 'refused', json: async () => said };
  });
  list = new VariantsList({ editionId: 'e', judged: (states) => told.push([...states]) });
});
afterEach(() => vi.unstubAllGlobals());

describe('judging the variants ticked', () => {
  it('sends those that are not judged so yet, together, and says how many were changed', async () => {
    const entries = [entry('a'), entry('b', { reviewed: true }), entry('c')];
    list.tickAll(entries, true);
    await list.keep(entries);
    expect(asked).toEqual([
      { method: 'POST', body: { judgement: 'reviewed', variants: [variant('a'), variant('c')] } },
    ]);
    expect(told).toEqual([
      [
        { ...variant('a'), reviewed: true },
        { ...variant('c'), reviewed: true },
      ],
    ]);
    expect(list.message?.text).toBe(s.kept(2));
    expect(list.ticked.size).toBe(0);
    // Pressed twice, one request is sent.
    await Promise.all([list.minor(entries), list.minor(entries)]);
    expect(asked).toHaveLength(2);
    expect(list.message?.text).toBe(s.markedMinor(3));
  });

  it('takes the mark of minor back only where all of them have it', async () => {
    await list.minor([entry('a', { minor: true }), entry('b')]);
    expect(asked[0]!.body).toEqual({ judgement: 'minor', variants: [variant('b')] });
    await list.minor([entry('a', { minor: true }), entry('b', { minor: true })]);
    expect(asked[1]!.body).toEqual({
      judgement: 'notMinor',
      variants: [variant('a'), variant('b')],
    });
    expect(list.message?.text).toBe(s.notMinor(2));
  });

  it('asks nothing where nothing is ticked, or all are reviewed', async () => {
    await list.minor([]);
    expect(list.message).toEqual({ text: s.noneTicked, act: null });
    await list.keep([entry('a', { reviewed: true })]);
    expect(list.message).toEqual({ text: s.already, act: null });
    expect(asked).toEqual([]);
  });

  it('leaves out a variant over more words than a judgement can name, and says so', async () => {
    const long = 'x'.repeat(2001);
    await list.minor([entry('a'), entry(long)]);
    expect(asked[0]!.body.variants).toEqual([variant('a')]);
    expect(told[0]).toEqual([{ ...variant('a'), minor: true }]);
    expect(list.message?.text).toBe(`${s.markedMinor(1)}; ${s.tooLong(1)}`);
    await list.minor([entry(long)]);
    expect(asked).toHaveLength(1);
    expect(list.message).toEqual({ text: s.tooLong(1), act: null });
  });

  it('takes the act back, but for what the server says has been judged since', async () => {
    await list.keep([entry('a'), entry('b')]);
    answer = () => ({ left: [{ ...variant('b'), reviewed: true, minor: true }] });
    await list.undo();
    expect(asked[1]).toEqual({
      method: 'DELETE',
      body: { judgement: 'reviewed', at, changed: [variant('a'), variant('b')] },
    });
    expect(told[1]).toEqual([
      { ...variant('a'), reviewed: false },
      { ...variant('b'), reviewed: true, minor: true },
    ]);
    expect(list.message).toEqual({ text: `${s.undone(1)}; ${s.left(1)}`, act: null });
    // It is taken back once.
    await list.undo();
    expect(asked).toHaveLength(2);
  });

  it('changes nothing where the server refuses, and keeps the ticks and the way back', async () => {
    const entries = [entry('a')];
    list.tickAll(entries, true);
    await list.keep(entries);
    const { message } = list;
    list.tickAll(entries, true);
    answer = () => null;
    await list.undo();
    expect(list.message).toEqual({ text: s.notUndone, act: message!.act });
    await list.minor(entries);
    expect(list.message).toEqual({ text: s.notJudged, act: null });
    expect(list.ticked.size).toBe(1);
    expect(told).toHaveLength(1);
  });

  it('lets go of the ticks of what is no longer listed', () => {
    const [a, b] = [entry('a'), entry('b')];
    list.tickAll([a, b], true);
    list.keepTicksOf([b]);
    expect([...list.ticked]).toEqual([b.id]);
    list.tick(b.id, false);
    expect(list.ticked.size).toBe(0);
  });
});
