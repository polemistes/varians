/**
 * Working in the edition editor, over verses of a play in two witnesses:
 *
 * - V has the verses 40 to 51 in the order of the work, each on its line.
 * - R has 48 between 45 and 46, names of speakers before three of its verses,
 *   in no segment, and other words in some of them.
 *
 * Every test has an edition of its own, whose text is V's.
 *
 * Speakers are put in with one small field, which knows the persons already
 * used; it changes and removes them too, here or everywhere. The variant one
 * steps to stands at the top of the band, and has a key for each of its
 * buttons. The order of verses is counted, stepped to and reviewed as any
 * other variant is. The witness beside the text stands in its own order and
 * follows the caret, and so it stands in the reader's panel. Ctrl+Z takes
 * back whatever was done last, an adoption and a moved line as well as what is
 * typed, wherever the focus is, and the edition's list of adopted conjectures
 * follows; another's work it leaves alone. A note says on which words it
 * stands, and is opened again to be changed. The windows say what cannot be
 * undone: that a conjecture is public as soon as it is saved, and that a
 * version is read at its address for good; and Publish… says how many variants
 * are left to review. A line that is moved keeps its height in the window.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import {
  SCHEME_PRESETS,
  fromText,
  isToken,
  newId,
  type Item,
  type Obj,
  type Stream,
  type Token,
} from '@varians/core';
import {
  conjectures,
  createDatabase,
  editionAdoptions,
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
import { s } from '../src/lib/strings/en';
import { editor as ed } from '../src/lib/strings/editor';
import { reader as rd } from '../src/lib/strings/reader';
import { recordActions as ra } from '../src/lib/strings/record-actions';
import { registry } from '../src/lib/strings/registry';
import { versions as vs } from '../src/lib/strings/versions';
import { replaceContent } from '../src/lib/server/documents/service.ts';
import { DEFAULT_CONVENTIONS } from '../src/lib/server/seed/sample.ts';
import { resolveLabels, schemeOfWork } from '../src/lib/server/segments.ts';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `edit-${stamp}@example.org`;
const password = 'a long enough password';
const WORK = `edit-work-${stamp}`;
const SLUGS = ['r', 'v'].map((x) => `edit-${x}-${stamp}`);
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots/edition-editor';

const LINES = [
  'τί δʼ ἂν γυναῖκες φρόνιμον ἐργασαίατο',
  'ἢ λαμπρόν αἳ καθήμεθʼ ἐξηνθισμέναι',
  'κροκωτοφοροῦσαι καὶ κεκαλλωπισμέναι',
  'καὶ Κιμμερικʼ ὀρθοστάδια καὶ περιβαρίδας',
  'ταῦτʼ αὐτὰ γάρ τοι κἄσθʼ ἃ σώσειν προσδοκῶ',
  'τὰ κροκωτίδια καὶ τὰ μύρα καὶ ταὶ περιβαρίδες',
  'χἤγχουσα καὶ τὰ διαφανῆ χιτώνια',
  'τίνα δὴ τρόπον ποθʼ ὥστε τῶν νῦν μηδένα',
  'ἀνδρῶν ἐπʼ ἀλλήλοισιν ἄρασθαι δόρυ',
  'κροκωτὸν ἄρα νὴ τὼ θεὼ ʼγὼ βάψομαι',
  'μηδʼ ἀσπίδα λαβεῖν Κιμμερικὸν ἐνδύσομαι',
  'μηδὲ ξιφίδιον κτήσομαι περιβαρίδας',
];
const LABELS = LINES.map((_, k) => String(40 + k));
/** A verse as R has it. */
const inR = (line: string) =>
  line
    .replace('λαμπρόν', 'λαμπρὸν')
    .replace('κεκαλλωπισμέναι', 'κεκαλυμμέναι')
    .replace('σώσειν', 'σῶσαι')
    .replace('δόρυ', 'ξίφος')
    .replace('λαβεῖν ', '')
    .replace('κτήσομαι', 'ἐνθεῖν');
/** The verses in R's order. */
const ORDER_OF_R = [0, 1, 2, 3, 4, 5, 8, 6, 7, 9, 10, 11];
const NAMES_IN_R: Record<number, string> = { 4: 'λυ', 7: 'κα', 9: 'κα' };

let db: Database;
let pool: ReturnType<typeof createDatabase>['pool'];
let userId = '';
let workId = '';
let segmentOf: Map<string, string>;
const transcripts: { id: string; witnessId: string; siglum: string }[] = [];
/** V's words, verse by verse: an edition's are taken from them. */
const wordsOfV: Token[][] = [];

function verses(order: number[], textOf: (k: number) => string, names: Record<number, string>) {
  const items: Item[] = [];
  order.forEach((k, n) => {
    if (n > 0) items.push({ kind: 'break', id: newId(), type: 'line' });
    const words = fromText(textOf(k), { lang: 'grc' }).items as Token[];
    words[0]!.segment = { segmentId: segmentOf.get(LABELS[k]!)! };
    if (names[k]) items.push({ kind: 'token', id: newId(), form: names[k]!, unassigned: true });
    items.push(...words);
  });
  return items;
}

/** A draft edition of the verses as V has them, with nothing else in it. */
async function makeEdition(name: string): Promise<{ id: string; slug: string }> {
  const [id, slug] = [newId(), `edit-${name}-${stamp}`];
  const V = transcripts.find((t) => t.siglum === 'V')!;
  await db.insert(editions).values({
    id,
    workId,
    slug,
    title: `Lysistrata, ${name}`,
    editors: ['Editor'],
    ownerId: userId,
    conventions: { ...DEFAULT_CONVENTIONS, lineation: 'verse' },
  });
  const items: Item[] = LINES.flatMap((_, k) => [
    ...(k > 0 ? [{ kind: 'break', id: newId(), type: 'line' } as Item] : []),
    ...wordsOfV[k]!.map((word) => ({
      ...word,
      id: newId(),
      source: { kind: 'witness' as const, transcriptionId: V.id, tokenIds: [word.id] },
    })),
  ]);
  await replaceContent(db, 'edition', id, userId, 0, { items }, 'start');
  await db.insert(editionSigla).values(
    transcripts.map((t, position) => ({
      editionId: id,
      witnessId: t.witnessId,
      transcriptionId: t.id,
      siglum: t.siglum,
      position,
    })),
  );
  return { id, slug };
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  ({ db, pool } = createDatabase(DATABASE_URL));
  const page = await browser.newPage();
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Edition Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  await page.close();
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  userId = user!.id;
  const schemeId = newId();
  await db.insert(referenceSchemes).values({
    id: schemeId,
    name: `Verse ${stamp}`,
    levels: SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!.scheme.levels,
    createdBy: userId,
  });
  workId = newId();
  await db
    .insert(works)
    .values({ id: workId, slug: WORK, title: `Lysistrata ${stamp}`, schemeId, createdBy: userId });
  const segments = await resolveLabels(db, await schemeOfWork(db, workId), LABELS);
  segmentOf = new Map([...segments].map(([label, segment]) => [label, segment.id]));
  for (const [k, siglum] of ['R', 'V'].entries()) {
    const witnessId = newId();
    await db.insert(witnesses).values({
      id: witnessId,
      slug: SLUGS[k]!,
      siglum,
      name: `Codex ${siglum}`,
      createdBy: userId,
    });
    const id = newId();
    await db
      .insert(transcriptions)
      .values({ id, witnessId, name: 'Lysistrata', ownerId: userId, keepsWrittenForm: false });
    const items =
      siglum === 'R'
        ? verses(ORDER_OF_R, (n) => inR(LINES[n]!), NAMES_IN_R)
        : verses(
            LINES.map((_, n) => n),
            (n) => LINES[n]!,
            {},
          );
    await replaceContent(db, 'transcription', id, userId, 0, { items }, 'seed');
    transcripts.push({ id, witnessId, siglum });
    if (siglum === 'V') {
      let verse: Token[] = [];
      for (const item of items) {
        if (isToken(item)) verse.push(item);
        else {
          wordsOfV.push(verse);
          verse = [];
        }
      }
      wordsOfV.push(verse);
    }
  }
});

test.afterAll(async () => {
  await db.delete(works).where(eq(works.slug, WORK));
  await db.delete(witnesses).where(inArray(witnesses.slug, SLUGS));
  await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, userId));
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

async function openEditor(page: Page, edition: { slug: string }) {
  await page.goto('/login');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password).fill(password);
  await page.getByRole('button', { name: s.auth.logInAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await page.goto(`/editions/${edition.slug}/edit`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.cm-content .cm-line')).toHaveCount(LINES.length);
}

/** The edition's text is saved, and the segments an edit touched are compared again. */
async function saved(page: Page) {
  await expect(page.locator('[aria-live=polite]').first()).toHaveText('Saved', { timeout: 15_000 });
  await expect(page.locator('.apparatus-band [aria-busy=true]')).toHaveCount(0, {
    timeout: 15_000,
  });
}

/** The text of the draft as it is stored, verse by verse: `@` before a speaker. */
async function stored(id: string): Promise<string[]> {
  const [row] = await db
    .select({ content: editions.content })
    .from(editions)
    .where(eq(editions.id, id));
  const labels = new Map([...segmentOf].map(([label, segment]) => [segment, label]));
  const lines: string[] = [''];
  for (const item of (row!.content as Stream).items) {
    if (item.kind === 'break') {
      lines.push('');
      continue;
    }
    const start = item.segment?.segmentId ? `${labels.get(item.segment.segmentId)}: ` : '';
    const shown = isToken(item) ? item.form : `@${(item as Obj).text}`;
    lines[lines.length - 1] += `${lines[lines.length - 1] ? ' ' : ''}${start}${shown}`;
  }
  return lines;
}

/** A picture in the light theme and in the dark. */
async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    // Windows and menus fade in and out.
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png` });
  }
  await page.evaluate((value) => {
    if (value === undefined) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
  }, before);
}

const word = (page: Page, form: string): Locator =>
  page.locator('.cm-content .cm-token').getByText(form, { exact: true }).first();

test('a speaker is put in, changed and removed with one small field', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('speakers');
  await openEditor(page, edition);
  const field = page.getByRole('dialog', { name: ed.dialogs.speaker.title });
  const input = field.getByRole('combobox');
  const persons = field.getByRole('option');
  const speakers = page.locator('.cm-object-paratext');

  // Nobody has spoken yet: nothing is proposed, and a name is taken as it is typed.
  await word(page, 'δʼ').click();
  await page.keyboard.press('Alt+i');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(persons).toHaveCount(0);
  await page.keyboard.type('Καλονίκη');
  await page.keyboard.press('Enter');
  await expect(field).toHaveCount(0);
  await expect(speakers).toHaveText(['Καλονίκη']);
  // It stands before the word the caret was in, and typing goes on in the text.
  await expect(page.locator('.cm-content .cm-line').first()).toContainText('τί Καλονίκη δʼ ἂν');
  await expect(page.locator('.cm-content')).toBeFocused();

  // From the menu the field has the caret too. With the field kept open, a click takes it to the next place.
  await word(page, 'ταῦτʼ').click();
  await page.getByRole('button', { name: ed.dialogs.insert.menu, exact: true }).click();
  await page.getByRole('menuitem', { name: ed.dialogs.insert.speaker }).click();
  await expect(input).toBeFocused();
  await expect(persons).toHaveText(['1 Καλονίκη']);
  await field.getByText(ed.dialogs.speaker.keepOpen).click();
  await input.click();
  await page.keyboard.type('Λυσιστράτη');
  await shoot(page, 'speaker-new');
  await page.keyboard.press('Enter');
  await expect(field).toBeVisible();
  await expect(speakers).toHaveText(['Καλονίκη', 'Λυσιστράτη']);

  // In a dialogue of two, the one who spoke last but one is proposed.
  await word(page, 'τίνα').click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Καλονίκη');
  await expect(persons).toHaveText(['1 Καλονίκη', '2 Λυσιστράτη']);
  await shoot(page, 'speaker-proposed');
  await page.keyboard.press('Enter');
  await expect(speakers).toHaveText(['Καλονίκη', 'Λυσιστράτη', 'Καλονίκη']);
  // A number takes a person, and letters narrow the list whatever their accents and capitals.
  await word(page, 'ἀνδρῶν').click();
  await expect(input).toHaveValue('Λυσιστράτη');
  await page.keyboard.press('2');
  await expect(speakers).toHaveCount(4);
  await word(page, 'κροκωτὸν').click();
  await expect(input).toHaveValue('Καλονίκη');
  await page.keyboard.type('κα');
  await expect(persons).toHaveText(['1 Καλονίκη', `${ed.dialogs.speaker.fresh} κα`]);
  await page.keyboard.press('Enter');
  await expect(speakers.last()).toHaveText('Καλονίκη');
  // Ctrl+Z in the field, with nothing typed, is the text's.
  await page.keyboard.press('Control+z');
  await expect(speakers).toHaveCount(4);
  await expect(input).toBeFocused();
  await page.keyboard.press('Control+Shift+z');
  await expect(speakers).toHaveCount(5);
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  // Each number stands in the margin, once.
  await expect(page.locator('.cm-segment-label')).toHaveText(LABELS);
  await expect(page.locator('.cm-segment-inline')).toHaveCount(0);

  // A click on a speaker opens the field to change it, here or everywhere, or to remove it.
  await speakers.first().click();
  await expect(input).toHaveValue('Καλονίκη');
  await expect(field.getByText(ed.dialogs.speaker.keepOpen)).toBeVisible();
  await field.getByLabel(ed.dialogs.speaker.everywhere(3)).check();
  await input.fill('Καλονίκα');
  await shoot(page, 'speaker-change');
  await field.getByRole('option', { name: 'Καλονίκα' }).click();
  // The field was kept open, and stands on the speaker.
  await expect(speakers).toHaveText([
    'Καλονίκα',
    'Λυσιστράτη',
    'Καλονίκα',
    'Λυσιστράτη',
    'Καλονίκα',
  ]);
  await field.getByText(ed.dialogs.speaker.keepOpen).click();
  await input.press('Escape');
  await speakers.first().click();
  await field.getByRole('button', { name: ed.dialogs.speaker.remove, exact: true }).click();
  await expect(field).toHaveCount(0);
  await expect(speakers).toHaveCount(4);

  // A selected word gives way to the speaker; one a step went to does not.
  await word(page, 'χἤγχουσα').dblclick();
  await page.keyboard.press('Alt+i');
  await expect(field.getByText(`${ed.dialogs.speaker.instead} χἤγχουσα`)).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await shoot(page, 'speaker-instead-1024');
  await page.setViewportSize({ width: 1440, height: 900 });
  // One person alone has spoken before: nobody is proposed.
  await expect(input).toHaveValue('');
  await page.keyboard.press('2');
  await expect(word(page, 'χἤγχουσα')).toHaveCount(0);
  await saved(page);
  const text = await stored(edition.id);
  expect(text[4]).toBe('44: @Λυσιστράτη ταῦτʼ αὐτὰ γάρ τοι κἄσθʼ ἃ σώσειν προσδοκῶ');
  expect(text[6]).toBe('46: @Καλονίκα καὶ τὰ διαφανῆ χιτώνια');
  expect(text[7]).toBe('47: @Καλονίκα τίνα δὴ τρόπον ποθʼ ὥστε τῶν νῦν μηδένα');
  await page.locator('.apparatus-band').getByText('κεκαλλωπισμέναι').first().click();
  await page.keyboard.press('Alt+i');
  await expect(field).toBeVisible();
  await expect(field.getByText(ed.dialogs.speaker.instead)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(word(page, 'κεκαλλωπισμέναι')).toBeVisible();
});

const band = (page: Page) => page.locator('.apparatus-band');
const active = (page: Page) => band(page).locator('[data-active]');

/** The active variant stands at the top of the band, directly under the label of its segment. */
async function atTheTop(page: Page, label: string) {
  await expect
    .poll(() =>
      band(page).evaluate((node) => {
        const entry = node.querySelector('[data-active]');
        const head = entry?.closest('section')?.querySelector('.section-head');
        if (!entry || !head) return 'nothing is active';
        const { top } = node.getBoundingClientRect();
        const above = Math.round(head.getBoundingClientRect().top - top);
        const under = Math.round(
          entry.getBoundingClientRect().top - head.getBoundingClientRect().bottom,
        );
        return `${head.querySelector('h3')!.textContent!.trim()}: ${above}, ${under}`;
      }),
    )
    .toMatch(new RegExp(`^${label}: 0, [0-2]$`, 'u'));
}

test('with the field kept open the first click on any word brings it, and no key goes into the text', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('kept');
  await openEditor(page, edition);
  await expect(page.locator('.cm-content .vs-site').first()).toBeVisible();
  const field = page.getByRole('dialog', { name: ed.dialogs.speaker.title });
  const input = field.getByRole('combobox');
  const speakers = page.locator('.cm-object-paratext');
  await word(page, 'τί').click();
  await page.keyboard.press('Alt+i');
  await field.getByText(ed.dialogs.speaker.keepOpen).click();
  await input.click();
  await page.keyboard.type('Λυσιστράτη');
  await page.keyboard.press('Enter');
  await expect(speakers).toHaveCount(1);

  // Words with a variant, which are drawn anew as they become the active one: one click, and Enter.
  for (const [k, form] of ['λαμπρόν', 'κεκαλλωπισμέναι', 'σώσειν'].entries()) {
    await word(page, form).click();
    await expect(input).toBeFocused();
    await page.keyboard.press('1');
    await expect(speakers).toHaveCount(k + 2);
  }
  // A speaker before such a word is no harder to come to.
  await speakers.nth(1).click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('Λυσιστράτη');
  await expect(field.getByText(ed.dialogs.speaker.everywhere(4))).toBeVisible();

  // A field that has lost the keyboard to the text has it again with the next key.
  const text = page.locator('.cm-content');
  await word(page, 'δόρυ').click();
  await text.focus();
  await page.keyboard.press('Enter');
  await expect(speakers).toHaveCount(4);
  await expect(input).toBeFocused();
  await text.focus();
  await page.keyboard.press('k');
  await expect(input).toHaveValue('k');
  await text.focus();
  // Without a key, as dictation puts it in.
  await page.keyboard.insertText('α');
  await expect(input).toHaveValue('kα');
  await page.keyboard.press('Enter');
  await expect(speakers).toHaveCount(5);

  // Not kept open, it is closed by a click on such a word, and the keys are the text's again.
  await field.getByText(ed.dialogs.speaker.keepOpen).click();
  await word(page, 'κτήσομαι').click();
  await expect(field).toHaveCount(0);
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await expect(word(page, 'περιβαρίδα')).toBeVisible();

  await expect(page.locator('.cm-content .cm-line')).toHaveCount(LINES.length);
  await saved(page);
  const now = await stored(edition.id);
  expect(now[1]).toBe('41: ἢ @Λυσιστράτη λαμπρόν αἳ καθήμεθʼ ἐξηνθισμέναι');
  expect(now[2]).toBe('42: κροκωτοφοροῦσαι καὶ @Λυσιστράτη κεκαλλωπισμέναι');
  expect(now[4]).toBe('44: ταῦτʼ αὐτὰ γάρ τοι κἄσθʼ ἃ @Λυσιστράτη σώσειν προσδοκῶ');
  expect(now[8]).toBe('48: ἀνδρῶν ἐπʼ ἀλλήλοισιν ἄρασθαι @kα δόρυ');
  expect(now[11]).toBe('51: μηδὲ ξιφίδιον κτήσομαι περιβαρίδα');
});

test('the field for speakers goes with its word when the text is scrolled, also by the wheel over it', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 560 });
  const edition = await makeEdition('scrolled');
  await openEditor(page, edition);
  const field = page.getByRole('dialog', { name: ed.dialogs.speaker.title });
  const input = field.getByRole('combobox');
  const scroller = page.locator('.cm-scroller');
  const scrolled = () => scroller.evaluate((node) => node.scrollTop);
  expect(await scroller.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(
    120,
  );
  await word(page, 'κροκωτοφοροῦσαι').click();
  await page.keyboard.press('Alt+i');
  await expect(input).toBeFocused();
  /** How far the field is from its word. */
  const apart = async () => {
    const [at, of] = [await field.boundingBox(), await word(page, 'κροκωτοφοροῦσαι').boundingBox()];
    return Math.round(at!.y - of!.y);
  };
  const before = await apart();
  await field.hover();
  await page.mouse.wheel(0, 30);
  await expect.poll(scrolled).toBe(30);
  await expect.poll(apart).toBe(before);

  // Out of sight with its word, and back with it: a key brings both, and does nothing else.
  await scroller.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(field).toHaveCSS('opacity', '0');
  await page.keyboard.press('Enter');
  await expect(field).toHaveCSS('opacity', '1');
  await expect(input).toBeFocused();
  await expect.poll(apart).toBe(before);
  await expect(page.locator('.cm-object-paratext')).toHaveCount(0);
  await expect(page.locator('.cm-content .cm-line')).toHaveCount(LINES.length);
  await page.keyboard.type('Λυσιστράτη');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-object-paratext')).toHaveText(['Λυσιστράτη']);
});

/** Whether words look selected in the text: a ground under them, or the row of commands over them. */
async function looksSelected(page: Page): Promise<boolean> {
  const ground = await page.locator('.cm-selectionBackground').evaluateAll((nodes) =>
    nodes.some((node) => {
      const { backgroundColor } = getComputedStyle(node);
      return node.getBoundingClientRect().width > 0 && !/, 0\)$|\/ 0\)$/u.test(backgroundColor);
    }),
  );
  const row = page.getByRole('toolbar', { name: ed.dialogs.insert.marks });
  return ground || (await row.isVisible());
}

test('words a step went to take what is typed, or do not look selected', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('typed');
  await openEditor(page, edition);
  const text = page.locator('.cm-content');
  await page.getByRole('tab', { name: ed.variants.title }).click();
  const list = page.getByRole('region', { name: ed.variants.title });
  const entry = (name: string) => list.getByRole('row').filter({ hasText: name });

  // After a click in the side pane, Alt+N brings the keyboard to the text with it.
  await list.getByRole('button', { name: ed.keep, exact: true }).click();
  await page.keyboard.press('Alt+n');
  await expect(active(page)).toContainText('κεκαλλωπισμέναι');
  await expect(text).toBeFocused();
  await expect.poll(() => looksSelected(page)).toBe(true);
  await page.keyboard.type('κεκοσμημέναι');
  await expect(word(page, 'κεκοσμημέναι')).toBeVisible();
  await expect(word(page, 'κεκαλλωπισμέναι')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(word(page, 'κεκαλλωπισμέναι')).toBeVisible();
  await saved(page);

  // From an entry by the keyboard: the list keeps it, and the words are only lit.
  await entry('κεκαλλωπισμέναι').getByRole('button').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-content .vs-active')).toHaveText('κεκαλλωπισμέναι');
  await expect(entry('κεκαλλωπισμέναι').getByRole('button')).toBeFocused();
  await expect.poll(() => looksSelected(page)).toBe(false);
  await shoot(page, 'step-from-the-list');
  // The same with a button of the band pressed from the keyboard, which can be pressed again.
  const next = page.getByRole('button', { name: ed.workspace.nextUnreviewed });
  await next.focus();
  await page.keyboard.press('Space');
  await expect(active(page)).toContainText('σώσειν');
  await expect(next).toBeFocused();
  await expect.poll(() => looksSelected(page)).toBe(false);
  await page.keyboard.press('Space');
  await expect(active(page)).toContainText('46');
  await expect(word(page, 'σώσειν')).toBeVisible();

  // With the pointer, from the list, a button or the band, the words are the text's to type over.
  for (const press of [
    () => entry('σώσειν').getByRole('button').click(),
    () => band(page).locator('[data-site]').getByRole('button', { name: 'σώσειν' }).first().click(),
  ]) {
    await press();
    await expect(page.locator('.cm-content .vs-active')).toHaveText('σώσειν');
    await expect(text).toBeFocused();
    await expect.poll(() => looksSelected(page)).toBe(true);
  }
  await shoot(page, 'step-with-the-pointer');
  await next.click();
  await expect(text).toBeFocused();

  // Words that a step selected do not give way to a speaker.
  await entry('δόρυ').getByRole('button').click();
  await page.keyboard.press('Alt+n');
  await page.keyboard.press('Alt+i');
  const field = page.getByRole('dialog', { name: ed.dialogs.speaker.title });
  await expect(field.getByText(ed.dialogs.speaker.instead)).toHaveCount(0);
  await page.keyboard.type('Λυσιστράτη');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-object-paratext')).toHaveCount(1);
  await saved(page);
  const words = (lines: string[]) => lines.map((line) => line.replace(/@\S+ /u, ''));
  expect(words(await stored(edition.id))).toEqual(LINES.map((line, k) => `${LABELS[k]}: ${line}`));
});

test('the variant one steps to stands at the top of the band, and Alt+M marks it minor', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('minor');
  await openEditor(page, edition);
  const count = page.getByText(/variants to review|Every variant reviewed/u);
  await expect(count).toHaveText(ed.workspace.toReview(6, 6));
  const minor = active(page).getByRole('button', { name: ed.minor, exact: true });

  for (const label of ['42', '44', '46', '48']) {
    await page.keyboard.press('Alt+n');
    await atTheTop(page, label);
  }
  await shoot(page, 'band-at-the-top');
  // The mark is set and taken back by the key, as by the button.
  await page.keyboard.press('Alt+m');
  await expect(minor).toHaveAttribute('aria-pressed', 'true');
  await expect(count).toHaveText(ed.workspace.toReview(5, 5));
  await page.keyboard.press('Alt+m');
  await expect(minor).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Alt+m');
  await expect(minor).toHaveAttribute('aria-pressed', 'true');
  // From it one goes on to the next, also to the last, with room below it.
  for (const label of ['50', '51']) {
    await page.keyboard.press('Alt+n');
    await atTheTop(page, label);
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.keyboard.press('Alt+ArrowUp');
  await atTheTop(page, '50');
  await shoot(page, 'band-at-the-top-1024');
  // The variants passed over come round again; the minor one does not.
  await page.keyboard.press('Alt+ArrowUp');
  await atTheTop(page, '46');
});

test('the order of verses is reviewed like any other variant', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('order');
  await openEditor(page, edition);
  const count = page.getByText(/variants to review|Every variant reviewed/u);
  await expect(count).toHaveText(ed.workspace.toReview(6, 6));
  const keep = (name: string) => active(page).getByRole('button', { name, exact: true });
  /** The lines that are lit in the text. */
  const lit = () =>
    page
      .locator('.cm-content .cm-line')
      .evaluateAll((lines) =>
        lines.flatMap((line, k) => (line.querySelector('.vs-active') ? [k + 40] : [])),
      );

  await word(page, 'τὰ').click();
  await page.keyboard.press('Alt+n');
  await atTheTop(page, '46');
  await expect(active(page)).toContainText('46–48');
  await expect(active(page)).toContainText('48 46 47');
  expect(await lit()).toEqual([46, 47, 48]);
  // It has neither a kind nor a conjecture; the other verses it concerns name it.
  await expect(active(page).getByRole('button', { name: ed.register })).toHaveCount(0);
  await expect(active(page).getByRole('button', { name: /^(Textual|Interpretative)/ })).toHaveCount(
    0,
  );
  for (const label of ['47', '48']) {
    const section = band(page).locator('section', {
      has: page.getByRole('heading', { name: label, exact: true }),
    });
    await expect(section).toContainText(ed.variantAt('46–48'));
    await expect(section).not.toContainText(ed.noSites);
  }
  await shoot(page, 'order-active');

  // Kept, it is not come to again; and it is kept still when the page is opened anew.
  await page.keyboard.press('Alt+k');
  await expect(keep(ed.kept)).toBeVisible();
  await expect(count).toHaveText(ed.workspace.toReview(5, 6));
  await page.keyboard.press('Alt+n');
  await atTheTop(page, '48');
  await page.keyboard.press('Alt+ArrowUp');
  await atTheTop(page, '46');
  await page.reload();
  await expect(count).toHaveText(ed.workspace.toReview(5, 6));

  // Its lines moved into the other order, it lapses; moved back, the review holds again.
  await word(page, 'ἀνδρῶν').click();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(page.locator('.cm-segment-label')).toHaveText(
    [...LABELS].map((l) => ({ 47: '48', 48: '47' })[l] ?? l),
  );
  await saved(page);
  await expect(count).toHaveText(ed.workspace.toReview(6, 6));
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await saved(page);
  await expect(count).toHaveText(ed.workspace.toReview(5, 6));

  // Minor, it is shown to a reader who asks for minor variants, and to no other.
  const order = band(page).locator('[data-order]');
  await order.getByRole('button', { name: ed.minor, exact: true }).click();
  await expect(count).toHaveText(ed.workspace.toReview(5, 5));
  await page.goto(`/editions/${edition.slug}?draft=1`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: rd.toolbar.variants, exact: true }).click();
  const variants = page.getByRole('region', { name: rd.panels.variants, exact: true });
  await expect(variants).toContainText('δόρυ');
  await expect(variants).not.toContainText('46–48');
  await page.getByRole('button', { name: rd.toolbar.settings }).click();
  await page
    .getByRole('group', { name: rd.settings.minor })
    .getByText(rd.settings.minorShown, { exact: true })
    .click();
  await page.keyboard.press('Escape');
  await expect(variants).toContainText('46–48');
});

test('the witness beside the text stands in its own order and follows the caret', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // Low, so that the pane does not hold the whole text.
  await page.setViewportSize({ width: 1440, height: 640 });
  const edition = await makeEdition('witness');
  await openEditor(page, edition);
  const pane = page.locator('.witness-pane');
  const labels = pane.locator('[data-segment] > span');
  const ofR = ORDER_OF_R.map((k) => LABELS[k]!);
  await expect(labels).toHaveText(ofR);
  // A name that opens a verse stands with it, grey.
  await expect(pane.locator('[data-segment]', { hasText: 'ταῦτʼ' })).toContainText('λυ ταῦτʼ αὐτὰ');
  await expect(pane.locator('.text-ink-unassigned')).toHaveText(['λυ', 'κα', 'κα']);

  /** The words of the pane that are lit, and whether the first is in view. */
  const lit = async () => {
    await page.waitForTimeout(600);
    return pane.evaluate((node) => {
      const words = [...node.querySelectorAll('[data-lit]')];
      const view = node.querySelector('.overflow-y-auto')!.getBoundingClientRect();
      const box = words[0]?.getBoundingClientRect();
      return {
        words: words.map((x) => x.textContent!.trim()).join(' '),
        inView: !!box && box.top >= view.top && box.bottom <= view.bottom,
      };
    });
  };
  const verseInView = (label: string) =>
    pane.evaluate((node, name) => {
      const view = node.querySelector('.overflow-y-auto')!.getBoundingClientRect();
      const row = [...node.querySelectorAll('[data-segment]')].find(
        (x) => x.firstElementChild!.textContent === name,
      )!;
      const box = row.getBoundingClientRect();
      return box.top >= view.top && box.bottom <= view.bottom;
    }, label);

  expect(await verseInView('51')).toBe(false);
  await page.keyboard.press('Alt+ArrowUp');
  expect(await lit()).toEqual({ words: 'ἐνθεῖν', inView: true });
  await page.keyboard.press('Alt+n');
  expect(await lit()).toEqual({ words: 'κεκαλυμμέναι', inView: true });
  // Where the witness has nothing, and where the caret is in a verse without a variant, the verse is in view.
  await word(page, 'λαβεῖν').click();
  await expect.poll(() => verseInView('50')).toBe(true);
  await word(page, 'γυναῖκες').click();
  await expect.poll(() => verseInView('40')).toBe(true);
  // The order of verses: they are lit, in R's order.
  await word(page, 'χἤγχουσα').click();
  await page.keyboard.press('Alt+n');
  const { words, inView } = await lit();
  expect(words).toMatch(/^ἀνδρῶν ἐπʼ ἀλλήλοισιν ἄρασθαι ξίφος χἤγχουσα .* μηδένα$/u);
  expect(inView).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await shoot(page, 'witness-in-its-order');
  await page.setViewportSize({ width: 1024, height: 768 });
  await shoot(page, 'witness-in-its-order-1024');

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/editions/${edition.slug}?draft=1`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: rd.toolbar.witnesses, exact: true }).click();
  await expect(page.locator('.witness-text .witness-label')).toHaveText(ofR);
  await shoot(page, 'reader-witness-in-its-order');
});

test('a conjecture that is adopted has an entry over its own words, and the variant beside it stays reviewed', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('beside');
  await openEditor(page, edition);
  const entry = (words: string) => band(page).locator('[data-site]').filter({ hasText: words });
  const rows = (words: string) => entry(words).locator('.rows .row');

  // Both witnesses have ἄρασθαι; after it V has δόρυ and R ξίφος, which is reviewed.
  await word(page, 'δόρυ').click();
  await expect(active(page)).toContainText('ξίφος');
  await page.keyboard.press('Alt+k');
  await expect(entry('ξίφος').getByRole('button', { name: ed.kept, exact: true })).toBeVisible();
  await word(page, 'ἄρασθαι').dblclick();
  await page.keyboard.press('Alt+c');
  const window = page.getByRole('dialog', { name: ed.conjecture.title });
  await window.getByLabel(ed.conjecture.reading, { exact: true }).fill('αἴρειν τι');
  await window.getByLabel(ed.conjecture.proposer, { exact: true }).fill('Bentley');
  await window.getByRole('button', { name: ed.conjecture.registerAdopt }).click();
  await expect(word(page, 'αἴρειν')).toBeVisible();
  await saved(page);

  await expect(rows('Bentley')).toHaveText([
    /αἴρειν τι\s+Bentley, conjecture/u,
    /ἄρασθαι\s+R\s+V/u,
  ]);
  await expect(rows('ξίφος')).toHaveText([/δόρυ\s+V/u, /ξίφος\s+R/u]);
  await expect(entry('ξίφος').getByRole('button', { name: ed.kept, exact: true })).toBeVisible();
  // The conjecture is reviewed by its adoption, and is an entry of the list by itself too.
  await expect(entry('Bentley').getByRole('button', { name: ed.kept, exact: true })).toBeVisible();
  await shoot(page, 'conjecture-beside');
  await db.delete(conjectures).where(eq(conjectures.reading, 'αἴρειν τι'));
});

test('Ctrl+Z takes back whatever was done last, and the list of adopted conjectures follows', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('undo');
  const conjectureId = newId();
  await db.insert(conjectures).values({
    id: conjectureId,
    workId,
    segmentId: segmentOf.get('44')!,
    kind: 'substitution',
    lemma: 'σώσειν',
    reading: 'σῴζειν',
    proposer: 'Bentley',
    ownerId: userId,
  });
  const adopted = async () =>
    (
      await db.select().from(editionAdoptions).where(eq(editionAdoptions.editionId, edition.id))
    ).map((row) => row.conjectureId);
  await openEditor(page, edition);
  const start = await stored(edition.id);
  const line = (label: string) => page.locator('.cm-content .cm-line').nth(LABELS.indexOf(label));
  const row = (label: string, words: string) =>
    band(page)
      .locator('section', { has: page.getByRole('heading', { name: label, exact: true }) })
      .getByRole('button', { name: words });

  // Typing, a reading, a conjecture in its place, the absence of a word, and a line moved.
  await word(page, 'γυναῖκες').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ὦ');
  await row('42', 'κεκαλυμμέναι').click();
  await expect(line('42')).toContainText('κεκαλυμμέναι');
  await expect(page.getByRole('button', { name: ed.workspace.undoAdoption('42') })).toBeVisible();
  await saved(page);
  await row('44', 'σῶσαι').click();
  await saved(page);
  await row('44', 'σῴζειν').click();
  await saved(page);
  await expect(line('44')).toContainText('σῴζειν');
  await expect(band(page).getByText(ed.adopted, { exact: true })).toBeVisible();
  expect(await adopted()).toEqual([conjectureId]);
  await row('50', 'not in').click();
  await saved(page);
  await expect(line('50')).toHaveText('μηδʼ ἀσπίδα Κιμμερικὸν ἐνδύσομαι');
  await word(page, 'ἀνδρῶν').click();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await saved(page);
  const end = await stored(edition.id);
  expect(end[7]).toContain('48: ἀνδρῶν');

  // Taken back one by one, the last first, from the text and from the band.
  await page.keyboard.press('Control+z');
  await expect(line('47')).toContainText('τίνα');
  await page.keyboard.press('Control+z');
  await expect(line('50')).toContainText('λαβεῖν');
  await band(page).getByRole('button', { name: ed.note, exact: true }).first().focus();
  await page.keyboard.press('Control+z');
  await expect(line('44')).toContainText('σῶσαι');
  await saved(page);
  expect(await adopted()).toEqual([]);
  await expect(band(page).getByText(ed.adopted, { exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(line('44')).toContainText('σώσειν');
  await page.keyboard.press('Control+z');
  await expect(line('42')).toContainText('κεκαλλωπισμέναι');
  await page.keyboard.press('Control+z');
  await expect(line('40')).toHaveText(LINES[0]!);
  await saved(page);
  expect(await stored(edition.id)).toEqual(start);

  // And made again, to the end.
  for (let k = 0; k < 6; k++) await page.keyboard.press('Control+Shift+z');
  await saved(page);
  expect(await stored(edition.id)).toEqual(end);
  expect(await adopted()).toEqual([conjectureId]);
  await expect(band(page).getByText(ed.adopted, { exact: true })).toBeVisible();

  // The button is for the last adoption alone: with anything else done it is gone.
  await row('51', 'ἐνθεῖν').click();
  const button = page.getByRole('button', { name: ed.workspace.undoAdoption('51') });
  await expect(button).toBeVisible();
  await saved(page);
  await button.click();
  await expect(button).toHaveCount(0);
  await expect(line('51')).toHaveText(LINES[11]!);
  await saved(page);
  expect(await stored(edition.id)).toEqual(end);
  await db.delete(conjectures).where(eq(conjectures.id, conjectureId));
});

test('another’s change comes in, and Ctrl+Z leaves it alone', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('meanwhile');
  await openEditor(page, edition);
  const line = (k: number) => page.locator('.cm-content .cm-line').nth(k);
  const idOf = (form: string) => word(page, form).getAttribute('data-token');
  const [corrected, mine] = [await idOf('σώσειν'), await idOf('φρόνιμον')];

  await band(page).getByRole('button', { name: 'κεκαλυμμέναι' }).click();
  await saved(page);
  await word(page, 'φρόνιμον').dblclick();
  await page.keyboard.type('σοφόν');
  await saved(page);
  // The other edits the word just typed, and one elsewhere; this editor meets it with its next save.
  const response = await page.request.post(`/api/documents/edition/${edition.id}/ops`, {
    headers: { origin: 'http://localhost:4173' },
    data: {
      fromVersion: 3,
      ops: [
        { t: 'set', id: corrected, fields: { form: 'σῶσαι' } },
        { t: 'set', id: mine, fields: { form: 'σοφώτερον' } },
      ],
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  await word(page, 'δόρυ').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ὦ');
  await expect(page.getByText(ed.workspace.conflict)).toBeVisible({ timeout: 15_000 });
  await saved(page);
  await expect(line(8)).toHaveText(`${LINES[8]} ὦ`);
  await expect(line(0)).toContainText('σοφώτερον');
  await expect(line(4)).toContainText('σῶσαι');

  await page.keyboard.press('Control+z');
  await expect(line(8)).toHaveText(LINES[8]!);
  // The word the other has changed since stays as it is; the step before it is taken back.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(line(2)).toHaveText(LINES[2]!);
  await expect(line(0)).toContainText('σοφώτερον');
  await saved(page);
  const text = await stored(edition.id);
  expect(text[0]).toContain('γυναῖκες σοφώτερον');
  expect(text[4]).toContain('σῶσαι');
  expect(text[2]).toBe(`42: ${LINES[2]}`);
});

test('a note says on which words it stands, and can be edited', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('notes');
  await openEditor(page, edition);
  const section = band(page).locator('section', {
    has: page.getByRole('heading', { name: '46', exact: true }),
  });
  const asks = (words: string) => page.getByRole('dialog', { name: ed.noteTitle('46', words) });

  // On a word selected, from the toolbar.
  await word(page, 'χἤγχουσα').dblclick();
  await page.getByRole('toolbar').getByRole('button', { name: ed.note, exact: true }).click();
  await expect(asks('χἤγχουσα').getByRole('textbox').first()).toBeFocused();
  await page.keyboard.type('R has this verse afer 47.');
  await asks('χἤγχουσα').getByRole('button', { name: ed.noteSave }).click();
  await expect(asks('χἤγχουσα')).toHaveCount(0);
  await expect(section).toContainText('χἤγχουσα: R has this verse afer 47.');
  // A misprint is put right in the same window.
  await section.getByRole('button', { name: ra.note.editOf('46') }).click();
  await expect(asks('χἤγχουσα').getByRole('textbox').first()).toHaveValue(
    'R has this verse afer 47.',
  );
  await asks('χἤγχουσα').getByRole('textbox').first().fill('R has this verse after 48.');
  await shoot(page, 'note-edit');
  await asks('χἤγχουσα').getByRole('button', { name: ed.dialogs.save, exact: true }).click();
  await expect(section).toContainText('χἤγχουσα: R has this verse after 48.');

  // On the verse, from the band, with only the caret in it: no words are named.
  await word(page, 'διαφανῆ').click();
  await section.getByRole('button', { name: ed.note, exact: true }).click();
  await asks('').getByRole('textbox').first().fill('The whole verse.');
  await asks('').getByRole('button', { name: ed.noteSave }).click();
  await expect(section).toContainText('The whole verse.');
  await expect(section).not.toContainText(': The whole verse.');
  await word(page, 'χἤγχουσα').click();
  await shoot(page, 'notes-in-the-band');
  await page.reload();
  await expect(section).toContainText('χἤγχουσα: R has this verse after 48.');
});

test('the windows say what is public and for good, and Publish… how many variants are left', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('publish');
  await openEditor(page, edition);

  // From the Insert menu the window has the focus on its field, as it has from the key.
  await word(page, 'σώσειν').dblclick();
  await page.keyboard.press('Alt+c');
  const conjecture = page.getByRole('dialog', { name: ed.conjecture.title });
  await expect(conjecture).toContainText(registry.conjecture.publicNote);
  await expect(conjecture.getByLabel(ed.conjecture.reading, { exact: true })).toBeFocused();
  await shoot(page, 'conjecture-window');
  await page.keyboard.press('Escape');
  await expect(conjecture).toHaveCount(0);
  await word(page, 'δόρυ').click();
  await page.getByRole('button', { name: ed.dialogs.insert.menu, exact: true }).click();
  await page.getByRole('menuitem', { name: ed.dialogs.insert.conjecture }).click();
  await expect(conjecture.getByLabel(ed.conjecture.reading, { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');

  const publish = page.getByRole('dialog', { name: vs.publish.edition });
  await page.getByRole('button', { name: ra.edition.publishButton, exact: true }).click();
  await expect(publish).toContainText(vs.publish.body('edition', 1));
  await expect(publish).toContainText(ed.workspace.toReview(6, 6));
  await shoot(page, 'publish-window');
  await publish.getByRole('button', { name: ra.cancel }).click();
  // Reviewed one by one, none is left.
  for (let k = 0; k < 6; k++) {
    await page.keyboard.press('Alt+n');
    await expect(active(page)).toBeVisible();
    await page.keyboard.press('Alt+k');
    await expect(active(page).getByRole('button', { name: ed.kept, exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: ra.edition.publishButton, exact: true }).click();
  await expect(publish).toContainText(ed.allReviewed);
});

test('a line that is moved keeps its height in the window', async ({ page }) => {
  // Low, so that the text is longer than its pane.
  await page.setViewportSize({ width: 1440, height: 560 });
  const edition = await makeEdition('height');
  await openEditor(page, edition);
  await page.locator('.cm-scroller').evaluate((node) => (node.scrollTop = 100));
  const line = page.locator('.cm-content .cm-line', { hasText: 'κροκωτίδια' });
  const height = async () => {
    // The text is scrolled when it has been drawn.
    await page.waitForTimeout(250);
    return Math.round((await line.boundingBox())!.y);
  };
  await word(page, 'κροκωτίδια').dblclick();
  const stood = await height();
  const button = page.getByRole('toolbar').getByRole('button', { name: ed.workspace.lineDown });
  for (let k = 0; k < 2; k++) {
    await button.click();
    expect(Math.abs((await height()) - stood)).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press('Alt+Shift+ArrowUp');
  expect(Math.abs((await height()) - stood)).toBeLessThanOrEqual(1);
  await expect(page.locator('.cm-segment-label')).toHaveText(
    LABELS.map((l) => ({ 45: '46', 46: '45' })[l] ?? l),
  );
});
