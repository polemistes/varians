/**
 * Words beside the text: Unassign takes the names of speakers out of the
 * verses they are written in. They are typed and unassigned in one go, stand
 * grey with the number of the verse in the margin, are left out when the
 * lines are numbered, given back by the same button, and are shown in the
 * edition editor's witness pane and in the reader's witness panel without
 * making a variant. Names already typed as words of the verses are put right
 * together, from one of them, on every page. And what stands in a text and is
 * no word: a note asks for its text, and a note, a gap, a sign and a speaker
 * open on a click, to be changed or removed. The transcript's description is
 * told to its readers.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import {
  SCHEME_PRESETS,
  fromText,
  isToken,
  newId,
  segmentRuns,
  type Item,
  type Stream,
} from '@varians/core';
import {
  createDatabase,
  editionSigla,
  editions,
  segments,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
} from '@varians/db';
import { eq, inArray } from 'drizzle-orm';
import { s } from '../src/lib/strings/en';
import { editor as ed, objectStrings as obj } from '../src/lib/strings/editor';
import { reader as rd } from '../src/lib/strings/reader';
import { recordActions as ra } from '../src/lib/strings/record-actions';
import { workbench as w } from '../src/lib/strings/workbench';
import { publishTranscription } from '../src/lib/server/publish.ts';
import { DEFAULT_CONVENTIONS } from '../src/lib/server/seed/sample.ts';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `unassign-${stamp}@example.org`;
const password = 'a long enough password';
const workTitle = `Lysistrata loquens ${stamp}`;
const SLUGS = ['r', 'v'].map((x) => `unassign-${x}-${stamp}`);
const EDITION = `unassign-edition-${stamp}`;
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots/unassign';

const LINES = ['χαῖρʼ ὦ Καλονίκη', 'καὶ σύ γʼ ὦ Λυσιστράτη', 'τί συντετάραξαι'];

const ids = { r: '', v: '' };

async function register(page: Page) {
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Speaker Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
}

/** Two witnesses with the same three verses, nothing assigned yet, and an edition with no text. */
async function makeRecords() {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  const ownerId = user!.id;
  const [scheme] = await db
    .insert(referenceSchemes)
    .values({
      id: newId(),
      name: `Verse ${stamp}`,
      levels: SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!.scheme.levels,
      createdBy: ownerId,
    })
    .returning();
  const [work] = await db
    .insert(works)
    .values({
      id: newId(),
      slug: `unassign-${stamp}`,
      title: workTitle,
      schemeId: scheme!.id,
      createdBy: ownerId,
    })
    .returning();
  const found = await db
    .insert(witnesses)
    .values(
      SLUGS.map((slug, k) => ({
        id: newId(),
        slug,
        siglum: 'RV'[k]!,
        name: `Codex ${slug}`,
        createdBy: ownerId,
      })),
    )
    .returning();
  for (const [k, key] of (['r', 'v'] as const).entries()) {
    const [row] = await db
      .insert(transcriptions)
      .values({ id: newId(), witnessId: found[k]!.id, ownerId, name: `Text of ${key}` })
      .returning();
    ids[key] = row!.id;
  }
  const [edition] = await db
    .insert(editions)
    .values({
      id: newId(),
      slug: EDITION,
      title: `Lysistrata ${stamp}`,
      workId: work!.id,
      ownerId,
      conventions: { ...DEFAULT_CONVENTIONS, lineation: 'verse' },
    })
    .returning();
  await db.insert(editionSigla).values(
    found.map((witness, k) => ({
      editionId: edition!.id,
      witnessId: witness.id,
      transcriptionId: k === 0 ? ids.r : ids.v,
      siglum: 'RV'[k]!,
      position: k,
    })),
  );
  await pool.end();
}

test.afterAll(async () => {
  const { db, pool } = createDatabase(DATABASE_URL);
  await db.delete(editions).where(eq(editions.slug, EDITION));
  const rows = await db.select().from(witnesses).where(inArray(witnesses.slug, SLUGS));
  if (rows.length) {
    const list = rows.map((row) => row.id);
    await db.delete(transcriptions).where(inArray(transcriptions.witnessId, list));
    await db.delete(witnesses).where(inArray(witnesses.id, list));
  }
  await db.delete(works).where(eq(works.title, workTitle));
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (user) await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, user.id));
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

async function saved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: /^Saved/ })).toBeVisible({
    timeout: 15_000,
  });
}

/** A transcript's words with their segments, unassigned ones in brackets, line by line. */
async function stored(id: string): Promise<string[]> {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [row] = await db
    .select({ content: transcriptions.content })
    .from(transcriptions)
    .where(eq(transcriptions.id, id));
  const labels = new Map(
    (await db.select({ id: segments.id, label: segments.label }).from(segments)).map(
      (x) => [x.id, x.label] as const,
    ),
  );
  await pool.end();
  const stream = row!.content as Stream;
  return segmentRuns(stream).map((run) => {
    const words = stream.items
      .slice(run.from, run.to)
      .filter(isToken)
      .map((t) => (t.unassigned ? `[${t.form}]` : t.form));
    return `${run.segmentId ? labels.get(run.segmentId) : '-'}: ${words.join(' ')}`;
  });
}

async function open(page: Page, id: string) {
  await page.goto(`/transcriptions/${id}`);
  await page.waitForSelector('.cm-content');
  await page.waitForLoadState('networkidle');
}

/** Put the three verses in a transcript, as one's own text from elsewhere would be. */
async function fill(page: Page, id: string, lines: string[]) {
  const items: Item[] = lines.flatMap((line, k) => [
    ...(k > 0 ? [{ kind: 'break', id: newId(), type: 'line' } as Item] : []),
    ...fromText(line, { lang: 'grc' }).items,
  ]);
  const saving = await page.request.post(`/api/documents/transcription/${id}/ops`, {
    data: { fromVersion: 0, ops: [{ t: 'insert', after: null, items }] },
  });
  expect(saving.ok(), await saving.text()).toBe(true);
}

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password).fill(password);
  await page.getByRole('button', { name: s.auth.logInAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

/** Another transcript of R. */
async function another(name: string): Promise<string> {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [witness] = await db.select().from(witnesses).where(eq(witnesses.slug, SLUGS[0]!));
  const [user] = await db.select().from(users).where(eq(users.email, email));
  const [row] = await db
    .insert(transcriptions)
    .values({ id: newId(), witnessId: witness!.id, ownerId: user!.id, name })
    .returning();
  await pool.end();
  return row!.id;
}

async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  // Windows and menus fade in and out.
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

const colour = (word: Locator) => word.evaluate((node) => getComputedStyle(node).color);

async function numberLines(page: Page) {
  await page.getByRole('button', { name: w.tools.label, exact: true }).click();
  await page.getByRole('menuitem', { name: w.tools.numberLines }).click();
  const dialog = page.getByRole('dialog', { name: w.numbering.title });
  await dialog
    .getByLabel(w.workField.label, { exact: true })
    .selectOption({ label: w.workField.option(workTitle, null) });
  await dialog.getByLabel(w.numbering.start, { exact: true }).fill('6');
  await dialog.getByRole('button', { name: w.numbering.run, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test('names of speakers are unassigned, left out of the numbering, and make no variants', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1500, height: 950 });
  await register(page);
  await makeRecords();
  await fill(page, ids.r, LINES);
  await fill(page, ids.v, LINES);

  await open(page, ids.r);
  const line = (n: number) => page.locator('.cm-content .cm-line').nth(n);
  const word = (form: string) =>
    page
      .locator('.cm-content .cm-token')
      .filter({ hasText: new RegExp(`^${form}$`, 'u') })
      .first();
  const unassigned = page.locator('.cm-content .cm-unassigned');

  // A name typed before the first word of a verse, and one inside another, each with Alt+L.
  await line(0).click();
  await page.keyboard.press('Home');
  await page.keyboard.type('λυ ');
  await page.keyboard.press('Alt+l');
  await expect(unassigned).toHaveText(['λυ']);
  await expect(page.getByRole('status').first()).toContainText(w.unassign.done('λυ', 1, true));
  await page.keyboard.press('Home');
  // The caret stays where it was: what is typed next is another word, and of the text.
  await word('σύ').click();
  await page.keyboard.press('Home');
  await page.keyboard.type('κα ');
  await page.keyboard.press('Alt+l');
  await page.keyboard.type('αλλα ');
  await expect(unassigned).toHaveText(['λυ', 'κα']);
  await saved(page);
  expect(await stored(ids.r)).toEqual([
    '-: [λυ] χαῖρʼ ὦ Καλονίκη [κα] αλλα καὶ σύ γʼ ὦ Λυσιστράτη τί συντετάραξαι',
  ]);
  for (let k = 0; k < 5; k++) await page.keyboard.press('Backspace');

  // Grey, and told from the text that is only not yet assigned, in both themes.
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    expect(await colour(unassigned.first())).not.toBe(await colour(word('Καλονίκη')));
    await shoot(page, `workbench-${theme}`);
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

  // Numbered afterwards: each verse once, the names first in it and in none.
  await line(0).click();
  await numberLines(page);
  await saved(page);
  await expect(page.locator('.cm-segment-label')).toHaveText(['6', '7', '8']);
  await expect(page.locator('.cm-segment-inline')).toHaveCount(0);
  expect(await stored(ids.r)).toEqual([
    '6: [λυ] χαῖρʼ ὦ Καλονίκη',
    '7: [κα] καὶ σύ γʼ ὦ Λυσιστράτη',
    '8: τί συντετάραξαι',
  ]);

  // The button of the selection: pressed on such words, and it gives them back; undo takes them out again.
  await word('κα').dblclick();
  const button = page.getByRole('button', { name: w.toolbar.unassign, exact: true });
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await shoot(page, 'toolbar');
  await button.click();
  await expect(unassigned).toHaveText(['λυ']);
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+z');
  await expect(unassigned).toHaveText(['λυ', 'κα']);
  await saved(page);

  // Cut and pasted elsewhere it is the same word, and makes no boundary of a segment there or here.
  const caretAtEnd = async (n: number) => {
    await line(n).click();
    await page.keyboard.press('End');
  };
  await word('κα').dblclick();
  await page.keyboard.press('Control+x');
  await caretAtEnd(2);
  await page.keyboard.press('Space');
  await page.keyboard.press('Control+v');
  await expect(line(2)).toHaveText(/^τί συντετάραξαι κα\s*$/);
  await saved(page);
  expect(await stored(ids.r)).toEqual([
    '6: [λυ] χαῖρʼ ὦ Καλονίκη',
    '7: καὶ σύ γʼ ὦ Λυσιστράτη',
    '8: τί συντετάραξαι [κα]',
  ]);
  // Copied it is a new word, and of the text until it is unassigned.
  await word('κα').dblclick();
  await page.keyboard.press('Control+c');
  // The row over the selection stands over the line above it until it is sent away.
  await page.keyboard.press('Escape');
  await line(1).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Space');
  await expect(unassigned).toHaveText(['λυ', 'κα']);
  await saved(page);
  expect((await stored(ids.r))[1]).toBe('7: κα καὶ σύ γʼ ὦ Λυσιστράτη');
  await page.keyboard.press('Alt+l');
  await word('συντετάραξαι').dblclick();
  await page.keyboard.press('End');
  for (let k = 0; k < 3; k++) await page.keyboard.press('Backspace');
  await expect(unassigned).toHaveText(['λυ', 'κα']);
  await expect(page.locator('.cm-segment-label')).toHaveText(['6', '7', '8']);
  await saved(page);
  expect(await stored(ids.r)).toEqual([
    '6: [λυ] χαῖρʼ ὦ Καλονίκη',
    '7: [κα] καὶ σύ γʼ ὦ Λυσιστράτη',
    '8: τί συντετάραξαι',
  ]);

  // The other witness has the bare text, with its names nowhere.
  await open(page, ids.v);
  await line(0).click();
  await numberLines(page);
  await saved(page);

  // Copied into the edition the names stay behind, and no variant is only a name.
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: ed.dialogs.copyText.menu, exact: true }).click();
  const copy = page.getByRole('dialog', { name: ed.dialogs.copyText.title });
  await copy.getByRole('button', { name: ed.dialogs.copyText.copy, exact: true }).click();
  await expect(copy).toHaveCount(0);
  await expect(page.locator('.cm-content .cm-line')).toHaveText(LINES);
  await expect(page.locator('.cm-segment-label')).toHaveText(['6', '7', '8']);
  await expect(page.locator('.cm-segment-inline')).toHaveCount(0);
  // A speaker put in before the first word of a verse is in it: its number is in the margin, once.
  await page.locator('.cm-content .cm-line').nth(1).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Alt+i');
  const insert = page.getByRole('dialog', { name: ed.dialogs.insert.title });
  await insert.getByRole('textbox').first().fill('Καλονίκη');
  await insert.getByRole('button', { name: ed.dialogs.insert.insert, exact: true }).click();
  await expect(page.locator('.cm-object-paratext')).toHaveText('Καλονίκη');
  await expect(page.locator('.cm-segment-label')).toHaveText(['6', '7', '8']);
  await expect(page.locator('.cm-segment-inline')).toHaveCount(0);
  // The witness pane has the names where they stand, grey, and nothing to adopt in them.
  const pane = page.locator('.witness-pane');
  await expect(pane.locator('.text-ink-unassigned')).toHaveText(['λυ', 'κα']);
  await expect(page.getByText(/unsaved|saving/iu)).toHaveCount(0, { timeout: 15_000 });
  await shoot(page, 'witness-pane');

  await page.goto(`/editions/${EDITION}?draft=1`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: rd.toolbar.witnesses }).first().click();
  const panel = page.locator('.witness-text');
  await expect(panel.locator('.unassigned')).toHaveText(['λυ', 'κα']);
  await expect(page.locator('[data-variant]')).toHaveCount(0);
  await shoot(page, 'reader-panel');
});

test('the words written alike are unassigned together, and assigned again', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1500, height: 950 });
  await signIn(page);

  // The same verses with the names in them as words, and λυ once as a word of the text.
  const id = await another('With the names as words');
  await fill(page, id, ['λυ χαῖρʼ ὦ', 'κα καὶ σύ γʼ λυ: τί', 'κα οὐδὲν λυ', 'τὸ λυ ῥῆμα']);
  await open(page, id);
  const unassigned = page.locator('.cm-content .cm-unassigned');
  const status = page.getByRole('status').first();

  await page.locator('.cm-content .cm-token').first().dblclick();
  await page.keyboard.press('Alt+l');
  await expect(status).toContainText(`${w.unassign.done('λυ', 1, true)} ${w.unassign.alike(3)}`);
  await status.getByRole('button', { name: w.unassign.show }).click();
  let dialog = page.getByRole('dialog', { name: w.unassign.title });
  await expect(dialog.getByRole('checkbox')).toHaveCount(3);
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(3);
  await shoot(page, 'written-alike');
  // The word of the text is left.
  await dialog.getByRole('checkbox', { name: /ῥῆμα/ }).uncheck();
  await dialog.getByRole('button', { name: w.unassign.run(2, true), exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(unassigned).toHaveText(['λυ', 'λυ:', 'λυ']);
  await expect(status).toContainText(w.unassign.done(null, 2, true));
  // One change: one undo takes both back.
  await page.keyboard.press('Control+z');
  await expect(unassigned).toHaveText(['λυ']);
  await page.keyboard.press('Control+Shift+Z');
  await expect(unassigned).toHaveCount(3);

  // The other way: one assigned again offers the others.
  await page.locator('.cm-content .cm-unassigned').first().dblclick();
  await page.getByRole('button', { name: w.toolbar.unassign, exact: true }).click();
  await expect(status).toContainText(w.unassign.alike(2));
  await status.getByRole('button', { name: w.unassign.show }).click();
  dialog = page.getByRole('dialog', { name: w.unassign.title });
  await dialog.getByRole('button', { name: w.unassign.run(2, false), exact: true }).click();
  await expect(unassigned).toHaveCount(0);
  await saved(page);
});

test('a note asks for its text, and what is no word opens on a click', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1500, height: 950 });
  await signIn(page);
  const id = await another('With notes');
  await fill(page, id, LINES);
  const signs = await page.request.post(`/api/documents/transcription/${id}/ops`, {
    data: {
      fromVersion: 1,
      ops: [
        {
          t: 'insert',
          after: null,
          items: [{ kind: 'object', id: newId(), type: 'mark', attrs: { g: 'dipunct' } }],
        },
      ],
    },
  });
  expect(signs.ok(), await signs.text()).toBe(true);
  await open(page, id);
  const objects = page.locator('.cm-content .cm-object');
  await expect(objects).toHaveText(['\u2236']);
  const window = (name: string) => page.getByRole('dialog', { name, exact: true });
  const insert = async (item: string) => {
    await page.getByRole('button', { name: w.insert.label, exact: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };

  // Note… asks before anything is put in, with the caret in its field.
  await page.locator('.cm-content .cm-line').nth(1).click();
  await page.keyboard.press('End');
  await insert(w.insert.note);
  const note = window(obj.kinds.note!);
  await expect(note.getByLabel(obj.note)).toBeFocused();
  await expect(note.getByRole('button', { name: obj.remove })).toHaveCount(0);
  await expect(note.getByRole('button', { name: obj.save })).toBeDisabled();
  await expect(objects).toHaveCount(1);
  await page.keyboard.type('λυ in the margin');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await shoot(page, 'note');
  await note.getByRole('button', { name: obj.save }).click();
  await expect(objects).toHaveText(['\u2236', 'note']);

  // On a click it is read, changed, and taken away.
  await objects.last().click();
  await expect(note.getByLabel(obj.note)).toHaveValue('λυ in the margin');
  await note.getByLabel(obj.note).fill('λυ over the line');
  await note.getByRole('button', { name: obj.save }).click();
  await objects.last().click();
  await expect(note.getByLabel(obj.note)).toHaveValue('λυ over the line');
  await note.getByRole('button', { name: obj.remove }).click();
  await expect(objects).toHaveCount(1);
  await expect(page.locator('.cm-content .cm-line').nth(1)).toHaveText(LINES[1]!);

  // A gap is given its extent.
  await insert(w.insert.gapHint);
  await objects.last().click();
  const gap = window(obj.kinds.gap!);
  await expect(gap.getByLabel(obj.quantity)).toBeFocused();
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  await expect(objects.last()).toHaveText('[ca. 4]');

  // A sign says its name.
  await objects.first().click();
  await expect(window(obj.kinds.mark!)).toContainText('dipunct');
  await window(obj.kinds.mark!).getByRole('button', { name: obj.remove }).click();
  await expect(objects).toHaveCount(1);
  await saved(page);

  // In the edition, the speaker put in above.
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');
  const speaker = page.locator('.cm-object-paratext');
  await speaker.click();
  const said = window(obj.paratext.speaker!);
  await said.getByLabel(obj.text, { exact: true }).fill('Κλεονίκη');
  await said.getByRole('button', { name: obj.save }).click();
  await expect(speaker).toHaveText('Κλεονίκη');
  await speaker.click();
  await said.getByRole('button', { name: obj.remove }).click();
  await expect(speaker).toHaveCount(0);
  await expect(page.locator('.cm-segment-label')).toHaveText(['6', '7', '8']);
});

test('the description of a transcript is told to those who read a version of it', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  await signIn(page);
  const id = await another('With a description');
  await fill(page, id, LINES);
  await open(page, id);
  await page.getByRole('button', { name: ra.menu, exact: true }).click();
  await page.getByRole('menuitem', { name: ra.transcription.settings }).click();
  const settings = page.getByRole('dialog', { name: w.settings.title });
  const described = 'The scholia and glosses are not transcribed.';
  await settings.getByLabel(w.settings.description, { exact: true }).fill(described);
  await settings.getByRole('button', { name: w.settings.save, exact: true }).click();
  await expect(settings).toHaveCount(0);

  const { db, pool } = createDatabase(DATABASE_URL);
  const [user] = await db.select().from(users).where(eq(users.email, email));
  await publishTranscription(db, id, user!.id);
  await pool.end();
  // One who is not signed in.
  const reader = await (await browser.newContext()).newPage();
  await reader.goto(`/transcriptions/${id}`);
  await expect(reader.locator('[data-version-notes]')).toContainText(described);
  await reader.context().close();
});
