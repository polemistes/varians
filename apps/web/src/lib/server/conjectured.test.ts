/**
 * A conjecture that the edition prints is a variant of its own, over its own
 * words, and the variant beside it is what it was before, its review
 * included: v. 31 of the Lysistrata, where R has γʼ εἴχετο and V γὰρ
 * εἴχετο, and the conjecture is on the verb that both have. A version keeps
 * the words the conjecture was on when it was published.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SCHEME_PRESETS,
  fromText,
  isToken,
  newId,
  siteKey,
  siteTokenIds,
  type Item,
  type Stream,
  type Token,
} from '@varians/core';
import {
  createDatabase,
  editionSigla,
  editions,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
  type Database,
} from '@varians/db';
import { eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import { opsForAttachment } from '../edition/adopt-client.ts';
import { variantOf } from '../reader/variant.ts';
import {
  adoptConjecture,
  registerConjecture,
  reviewSite,
  reviewedSites,
  updateConjecture,
} from './conjectures.ts';
import { replaceContent, saveOps } from './documents/service.ts';
import { publishEdition } from './publish.ts';
import { editionView, reviewCount } from './reader.ts';
import { DEFAULT_CONVENTIONS } from './seed/sample.ts';
import { resolveLabels, schemeOfWork } from './segments.ts';

const url = process.env.DATABASE_URL_TEST ?? 'postgres://varians@127.0.0.1:54329/varians_test';
let db: Database;
let pool: pg.Pool;
const userId = newId();
const WORK = 'conjectured-words';
const SLUGS = ['conjectured-r', 'conjectured-v'];
const VERSES = { R: 'ἐπʼ ὀλίγου γʼ εἴχετο', V: 'ἐπʼ ὀλίγου γὰρ εἴχετο' };
const NEXT = 'ὡς ἔστʼ ἐν ἡμῖν';

let editionId: string;
let workId: string;
let segmentId: string;
let nextId: string;

function verses(first: string): Stream {
  const items: Item[] = [];
  for (const [text, id] of [
    [first, segmentId],
    [NEXT, nextId],
  ] as const) {
    if (items.length) items.push({ kind: 'break', id: newId(), type: 'line' });
    const words = fromText(text, { lang: 'grc' }).items as Token[];
    words[0]!.segment = { segmentId: id };
    items.push(...words);
  }
  return { items };
}

beforeAll(async () => {
  ({ db, pool } = createDatabase(url));
  await db.delete(works).where(eq(works.slug, WORK));
  await db.delete(witnesses).where(inArray(witnesses.slug, SLUGS));
  await db
    .insert(users)
    .values({ id: userId, email: `${userId}@test`, name: 'Editor', passwordHash: 'x' });
  const schemeId = newId();
  const preset = SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!;
  await db.insert(referenceSchemes).values({
    id: schemeId,
    name: `Verses ${schemeId}`,
    levels: preset.scheme.levels,
    createdBy: userId,
  });
  workId = newId();
  await db
    .insert(works)
    .values({ id: workId, slug: WORK, title: 'Lysistrata', schemeId, createdBy: userId });
  const segments = await resolveLabels(db, await schemeOfWork(db, workId), ['31', '32']);
  segmentId = segments.get('31')!.id;
  nextId = segments.get('32')!.id;
  editionId = newId();
  await db.insert(editions).values({
    id: editionId,
    workId,
    slug: `${WORK}-edition`,
    title: 'Lysistrata, an edition',
    editors: ['Editor'],
    ownerId: userId,
    conventions: DEFAULT_CONVENTIONS,
  });
  await replaceContent(db, 'edition', editionId, userId, 0, verses(VERSES.R), 'start');
  for (const [position, siglum] of (['R', 'V'] as const).entries()) {
    const [witnessId, transcriptionId] = [newId(), newId()];
    await db.insert(witnesses).values({
      id: witnessId,
      slug: SLUGS[position]!,
      siglum,
      name: `Codex ${siglum}`,
      createdBy: userId,
    });
    await db.insert(transcriptions).values({
      id: transcriptionId,
      witnessId,
      name: 'Lysistrata',
      ownerId: userId,
      keepsWrittenForm: false,
    });
    const content = verses(VERSES[siglum]);
    await replaceContent(db, 'transcription', transcriptionId, userId, 0, content, 'seed');
    await db
      .insert(editionSigla)
      .values({ editionId, witnessId, transcriptionId, siglum, position });
  }
});

afterAll(async () => {
  await db.delete(works).where(eq(works.slug, WORK));
  await db.delete(witnesses).where(inArray(witnesses.slug, SLUGS));
  await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, userId));
  await db.delete(users).where(eq(users.id, userId));
  await pool.end();
});

/** What the band and the reader's window list for the verse, of the draft or of a version. */
async function listed(version: number | null = null): Promise<string[]> {
  const view = await editionView(db, editionId, version);
  const passage = Object.values(view.segments).find((p) => p.segments[0]!.segmentId === segmentId)!;
  return passage.collation.sites.map((site) =>
    variantOf(passage, site.index, { sigla: view.sigla })!
      .rows.map((row) =>
        [
          row.words,
          ...row.chips.map((chip) => chip.siglum),
          ...row.rests.map((rest) => (rest.kind === 'conjecture' ? `(${rest.name})` : '(editor)')),
        ].join(' '),
      )
      .join(' : '),
  );
}

describe('a conjecture that the edition prints', () => {
  it('has an entry of its own, and leaves the one beside it and its review', async () => {
    expect(await listed()).toEqual(['γʼ R : γὰρ V']);
    const before = await editionView(db, editionId, null);
    const passage = Object.values(before.segments)[0]!;
    const [beside] = passage.collation.sites;
    const key = siteKey(beside!, passage.baseUnits);
    await reviewSite(db, editionId, segmentId, key, userId);
    expect(await reviewCount(db, editionId)).toEqual({ toReview: 0, variants: 1 });

    const verb = passage.baseUnits.find((unit) => unit.text === 'εἴχετο')!;
    const conjecture = await registerConjecture(
      db,
      {
        workId,
        segmentId,
        kind: 'substitution',
        lemma: 'εἴχετο',
        reading: 'ὠχεῖτʼ ἄρα',
        proposer: 'Quill',
        anchor: { editionId, tokenIds: verb.tokenIds },
      },
      userId,
    );
    // Not adopted, it is on the word it names.
    expect(await listed()).toEqual(['γʼ R : γὰρ V', 'εἴχετο R V : ὠχεῖτʼ ἄρα (Quill)']);

    const now = Object.values((await editionView(db, editionId, null)).segments)[0]!;
    const [index, [attachment]] = Object.entries(now.attachments)[0]! as [string, never[]];
    const site = now.collation.sites.find((s) => s.index === Number(index))!;
    const ops = opsForAttachment(before.content, now, site, attachment!, segmentId);
    await adoptConjecture(db, editionId, conjecture.id);
    await saveOps(db, 'edition', editionId, userId, 1, ops, 'adopt');

    const entries = ['γʼ R : γὰρ V', 'ὠχεῖτʼ ἄρα (Quill) : εἴχετο R V'];
    expect(await listed()).toEqual(entries);
    const after = await editionView(db, editionId, null);
    const adopted = Object.values(after.segments)[0]!;
    const words = after.content.items.filter(isToken);
    expect(
      siteTokenIds(adopted.collation.sites[1]!, adopted.baseUnits).map(
        (id) => words.find((word) => word.id === id)!.form,
      ),
    ).toEqual(['ὠχεῖτʼ', 'ἄρα']);
    // The variant beside it goes by the key it had, under which it was reviewed: only the conjecture's is left.
    expect(siteKey(adopted.collation.sites[0]!, adopted.baseUnits)).toBe(key);
    expect((await reviewedSites(db, editionId)).get(segmentId)?.has(key)).toBe(true);
    expect(await reviewCount(db, editionId)).toEqual({ toReview: 1, variants: 2 });

    // A version reads the record as it was; the draft as it is.
    await publishEdition(db, editionId, userId);
    await updateConjecture(db, conjecture.id, { lemma: 'γʼ εἴχετο' });
    expect(await listed(1)).toEqual(entries);
  });
});
