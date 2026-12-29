/**
 * Editorial notes of an edition: free text about a segment or some of its
 * words. The reader prints them with the apparatus.
 */
import { newId } from '@varians/core';
import { notes, users, type Database } from '@varians/db';
import { and, eq } from 'drizzle-orm';
import {
  citationsByRecord,
  setCitations,
  type CitationInput,
  type CitationView,
} from './bibliography.ts';

export interface NoteView {
  id: string;
  segmentId: string;
  tokenIds: string[];
  text: string;
  author: string | null;
  authorId: string | null;
}

/** A note as the window that changes it takes it: with what it cites. */
export interface NoteToEdit extends NoteView {
  citations: CitationView[];
}

export async function noteToEdit(
  db: Database,
  editionId: string,
  noteId: string,
): Promise<NoteToEdit | null> {
  const note = (await notesOf(db, editionId)).find((n) => n.id === noteId);
  if (!note) return null;
  return {
    ...note,
    citations: (await citationsByRecord(db, 'note', [noteId])).get(noteId) ?? [],
  };
}

export async function notesOf(db: Database, editionId: string): Promise<NoteView[]> {
  return db
    .select({
      id: notes.id,
      segmentId: notes.segmentId,
      tokenIds: notes.tokenIds,
      text: notes.text,
      author: users.name,
      authorId: notes.authorId,
    })
    .from(notes)
    .leftJoin(users, eq(users.id, notes.authorId))
    .where(eq(notes.editionId, editionId))
    .orderBy(notes.createdAt);
}

export async function addNote(
  db: Database,
  editionId: string,
  input: { segmentId: string; tokenIds?: string[]; text: string; citations?: CitationInput[] },
  authorId: string,
): Promise<NoteView> {
  const id = newId();
  await db.insert(notes).values({
    id,
    editionId,
    segmentId: input.segmentId,
    tokenIds: input.tokenIds ?? [],
    text: input.text.trim(),
    authorId,
  });
  if (input.citations?.length) await setCitations(db, { noteId: id, editionId }, input.citations);
  const [row] = (await notesOf(db, editionId)).filter((n) => n.id === id);
  return row!;
}

/** Change what a note says and, where they are given, what it cites; its words and its author stay. */
export async function updateNote(
  db: Database,
  editionId: string,
  noteId: string,
  change: { text: string; citations?: CitationInput[] },
): Promise<boolean> {
  const rows = await db
    .update(notes)
    .set({ text: change.text.trim() })
    .where(and(eq(notes.id, noteId), eq(notes.editionId, editionId)))
    .returning({ id: notes.id });
  if (rows.length === 0) return false;
  if (change.citations) await setCitations(db, { noteId, editionId }, change.citations);
  return true;
}

export async function deleteNote(
  db: Database,
  editionId: string,
  noteId: string,
): Promise<boolean> {
  const rows = await db
    .delete(notes)
    .where(and(eq(notes.id, noteId), eq(notes.editionId, editionId)))
    .returning({ id: notes.id });
  return rows.length > 0;
}
