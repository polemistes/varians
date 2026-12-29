/** The notes of an edition: written with what they cite, taken up to be changed, and changed in both. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEME_PRESETS, newId } from '@varians/core';
import {
  bibliographyItems,
  createDatabase,
  editions,
  referenceSchemes,
  users,
  works,
  type Database,
} from '@varians/db';
import { eq, inArray } from 'drizzle-orm';
import type pg from 'pg';
import { DEFAULT_CONVENTIONS } from './seed/sample.ts';
import { resolveLabels, schemeOfWork } from './segments.ts';
import { addNote, deleteNote, noteToEdit, notesOf, updateNote } from './notes.ts';

const url = process.env.DATABASE_URL_TEST ?? 'postgres://varians@127.0.0.1:54329/varians_test';
let db: Database;
let pool: pg.Pool;
const [userId, schemeId, workId, editionId, otherId] = Array.from({ length: 5 }, newId);
let segmentId = '';
const items = [newId(), newId()] as const;

beforeAll(async () => {
  ({ db, pool } = createDatabase(url));
  await db
    .insert(users)
    .values({ id: userId!, email: `${userId}@test`, name: 'Editor', passwordHash: 'x' });
  await db.insert(referenceSchemes).values({
    id: schemeId!,
    name: 'Verse',
    levels: SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!.scheme.levels,
    createdBy: userId!,
  });
  await db.insert(works).values({
    id: workId!,
    slug: `notes-${workId}`,
    title: 'Notes',
    schemeId: schemeId!,
    createdBy: userId!,
  });
  const found = await resolveLabels(db, await schemeOfWork(db, workId!), ['48']);
  segmentId = found.get('48')!.id;
  await db.insert(editions).values(
    [editionId!, otherId!].map((id) => ({
      id,
      workId: workId!,
      slug: `notes-${id}`,
      title: 'Notes',
      ownerId: userId!,
      conventions: DEFAULT_CONVENTIONS,
    })),
  );
  await db.insert(bibliographyItems).values(
    items.map((id, k) => ({
      id,
      entryType: 'book',
      citationKey: `notes-${id}`,
      fields: {},
      label: `West ${1998 + k}`,
    })),
  );
});

afterAll(async () => {
  await db.delete(works).where(eq(works.id, workId!));
  await db.delete(bibliographyItems).where(inArray(bibliographyItems.id, [...items]));
  await db.delete(referenceSchemes).where(eq(referenceSchemes.id, schemeId!));
  await db.delete(users).where(eq(users.id, userId!));
  await pool.end();
});

describe('a note', () => {
  it('is changed in its text and what it cites, and keeps its words and its author', async () => {
    const { id } = await addNote(
      db,
      editionId!,
      {
        segmentId,
        tokenIds: ['t1', 't2'],
        text: 'R has this verse after 45.',
        citations: [{ itemId: items[0], prenote: 'cf.', postnote: '45' }],
      },
      userId!,
    );
    expect(await noteToEdit(db, editionId!, id)).toMatchObject({
      text: 'R has this verse after 45.',
      tokenIds: ['t1', 't2'],
      citations: [{ itemId: items[0], label: 'West 1998', prenote: 'cf.', postnote: '45' }],
    });

    // The text alone: what it cites stays.
    expect(await updateNote(db, editionId!, id, { text: ' R has it after 45. ' })).toBe(true);
    expect(await noteToEdit(db, editionId!, id)).toMatchObject({
      text: 'R has it after 45.',
      citations: [{ itemId: items[0] }],
    });
    const cited = [{ itemId: items[1], prenote: null, postnote: '12' }];
    await updateNote(db, editionId!, id, { text: 'So R.', citations: cited });
    expect(await noteToEdit(db, editionId!, id)).toMatchObject({
      text: 'So R.',
      tokenIds: ['t1', 't2'],
      author: 'Editor',
      citations: [{ itemId: items[1], label: 'West 1999', postnote: '12' }],
    });
    await updateNote(db, editionId!, id, { text: 'So R.', citations: [] });
    expect((await noteToEdit(db, editionId!, id))!.citations).toEqual([]);
    expect(await notesOf(db, editionId!)).toHaveLength(1);

    // It is this edition's, and gone when it is deleted.
    expect(await updateNote(db, otherId!, id, { text: 'x', citations: cited })).toBe(false);
    expect(await noteToEdit(db, otherId!, id)).toBeNull();
    expect((await noteToEdit(db, editionId!, id))!.text).toBe('So R.');
    await deleteNote(db, editionId!, id);
    expect(await noteToEdit(db, editionId!, id)).toBeNull();
  });
});
