/**
 * The transcription workbench as one works in it, page after page: the image
 * keeps its magnification from one page to the next, which opens at its top,
 * and stands as it was left when one comes back; the text of another page is
 * shown from its first line, and the other form of a page from where it was.
 * What a deleted word leaves is put right when the caret has gone, the caret
 * stands after words pasted, and a word deleted in the normalized text is said
 * to be gone from the diplomatic one. A text is brought in with its lines
 * numbered, and the import leads to it. The commands over a selection, the list
 * of marks, and the windows of a correction and of an abbreviation.
 * Screenshots go to SHOTS_DIR (or E2E_SHOTS) when one is set.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SCHEME_PRESETS, fromText, newId, type Item, type Stream, type Token } from '@varians/core';
import {
  createDatabase,
  pages as pagesTable,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
  zones,
} from '@varians/db';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { imageKey } from '../src/lib/workbench/keys';
import type { KeptPlace } from '../src/lib/facsimile/place';
import { s } from '../src/lib/strings/en';
import { registry as r } from '../src/lib/strings/registry';
import { workbench as w } from '../src/lib/strings/workbench';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `workbench-${stamp}@example.org`;
const password = 'a long enough password';
const witnessName = `Codex Officinae ${stamp}`;
const workTitle = `Lysistrata officinae ${stamp}`;
const LABELS = ['1r', '1v', '2r'];
const SHOTS = process.env.SHOTS_DIR ?? process.env.E2E_SHOTS;

type Cookies = Parameters<ReturnType<Page['context']>['addCookies']>[0];
let cookies: Cookies = [];
const pageIds: Record<string, string> = {};
let witnessId = '';

/** A picture of a page: its label at the head and lines of writing under it, the images of different widths. */
async function picture(label: string): Promise<Buffer> {
  const width = 900 + LABELS.indexOf(label) * 300;
  const height = Math.round(width * 1.4);
  const lines = Array.from({ length: 30 }, (_, i) => {
    const y = height * (0.12 + i * 0.027);
    return `<text x="${width * 0.15}" y="${y}" font-size="${width / 34}">${label} στίχος ${i + 1} χαῖρʼ ὦ Λυσιστράτη</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#e9dcbd"/>
    <text x="${width * 0.8}" y="${height * 0.05}" font-size="${width / 16}">${label}</text>${lines.join('')}</svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

test.beforeAll(async ({ browser }) => {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Workbench Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  cookies = await context.cookies();
  await context.close();

  const { db, pool } = createDatabase(DATABASE_URL);
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  const createdBy = user!.id;
  const [scheme] = await db
    .insert(referenceSchemes)
    .values({
      id: newId(),
      name: `Verse ${stamp}`,
      levels: SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!.scheme.levels,
      createdBy,
    })
    .returning();
  await db.insert(works).values({
    id: newId(),
    slug: `workbench-${stamp}`,
    title: workTitle,
    schemeId: scheme!.id,
    createdBy,
  });
  witnessId = newId();
  await db.insert(witnesses).values({
    id: witnessId,
    slug: `workbench-${stamp}`,
    siglum: 'R',
    name: witnessName,
    hands: [
      { id: 'hand-1', label: 'm1', description: null, main: true },
      { id: 'hand-2', label: 'm2', description: null, main: false },
    ],
    createdBy,
  });
  for (const [k, label] of LABELS.entries()) {
    pageIds[label] = newId();
    await db.insert(pagesTable).values({
      id: pageIds[label],
      witnessId,
      label,
      position: k + 1,
      imageKind: 'iiif',
      imageIiif: `https://iiif.example.org/${label}`,
      imageWidth: 900 + k * 300,
      imageHeight: Math.round((900 + k * 300) * 1.4),
    });
  }
  await pool.end();
});

test.afterAll(async () => {
  const { db, pool } = createDatabase(DATABASE_URL);
  await db.delete(transcriptions).where(eq(transcriptions.witnessId, witnessId));
  await db.delete(witnesses).where(eq(witnesses.id, witnessId));
  await db.delete(works).where(eq(works.title, workTitle));
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (user) await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, user.id));
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

test.beforeEach(async ({ page }) => {
  await page.context().addCookies(cookies);
  await page.setViewportSize({ width: 1440, height: 900 });
  // The library of the images: one picture for every request of a page.
  await page.route('https://iiif.example.org/**', async (route) => {
    const url = new URL(route.request().url());
    const label = url.pathname.split('/')[1]!;
    const width = 900 + LABELS.indexOf(label) * 300;
    const headers = { 'access-control-allow-origin': '*' };
    if (url.pathname.endsWith('/info.json'))
      return route.fulfill({
        headers,
        json: {
          '@context': 'http://iiif.io/api/image/2/context.json',
          '@id': `https://iiif.example.org/${label}`,
          protocol: 'http://iiif.io/api/image',
          width,
          height: Math.round(width * 1.4),
          sizes: [{ width, height: Math.round(width * 1.4) }],
          profile: ['http://iiif.io/api/image/2/level0.json'],
        },
      });
    return route.fulfill({ headers, contentType: 'image/jpeg', body: await picture(label) });
  });
});

/** The text of some pages, by their labels; that of Staging under `''`. */
function paged(text: Record<string, string>): Stream {
  const items: Item[] = [];
  for (const [label, words] of Object.entries(text)) {
    if (label) items.push({ kind: 'break', id: newId(), type: 'page', pageId: pageIds[label]! });
    items.push(...fromText(words, { lang: 'grc' }).items);
  }
  return { items };
}

async function transcript(
  name: string,
  content: Stream,
  keepsWrittenForm = false,
): Promise<string> {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  const id = newId();
  await db
    .insert(transcriptions)
    .values({ id, witnessId, ownerId: user!.id, name, content, keepsWrittenForm });
  await pool.end();
  return id;
}

async function open(page: Page, id: string) {
  await page.goto(`/transcriptions/${id}`);
  await page.waitForLoadState('networkidle');
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/workbench-${name}.png` });
}

/** Go to a page by the chooser above the text. */
async function goTo(page: Page, label: string) {
  await page.getByRole('button', { name: w.pages.choose }).click();
  await page.getByRole('menuitem', { name: label }).click();
}

/** The words of a transcript as stored. */
async function tokens(id: string): Promise<Token[]> {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [found] = await db
    .select({ content: transcriptions.content })
    .from(transcriptions)
    .where(eq(transcriptions.id, id));
  await pool.end();
  return found!.content.items.filter((item): item is Token => item.kind === 'token');
}

/** The words of a transcript as stored, a line on each row, in the diplomatic form and in the normalized. */
async function stored(id: string): Promise<{ written: string; read: string }> {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [row] = await db
    .select({ content: transcriptions.content })
    .from(transcriptions)
    .where(eq(transcriptions.id, id));
  await pool.end();
  const text = (form: (token: Token) => string) =>
    row!.content.items
      .map((item) => (item.kind === 'token' ? `${form(item)} ` : item.kind === 'break' ? '\n' : ''))
      .join('')
      .replace(/ +$/gmu, '')
      .trim();
  return { written: text((t) => t.form), read: text((t) => t.norm ?? t.form) };
}

async function saved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: /^Saved/ })).toBeVisible({
    timeout: 15_000,
  });
}

/** The words of the text shown, by what they read. */
const word = (page: Page, form: string) =>
  page.locator('.cm-content .cm-token').getByText(form, { exact: true }).first();

const verses = (label: string, n = 60) =>
  Array.from({ length: n }, (_, i) => `${label} στίχος ${i + 1}`).join('\n');

test.describe('from page to page', () => {
  /** Where the image stood last, as the browser keeps it. */
  const place = (page: Page, id: string) =>
    page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? 'null'),
      imageKey(id),
    ) as Promise<(KeptPlace & Record<string, unknown>) | null>;

  test('the image keeps its magnification, and opens at the top of the next page', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await transcript('Imago', paged({ '1r': 'χαῖρε', '1v': 'καὶ σύ', '2r': 'τί δʼ' }));
    await open(page, id);
    const pane = page.getByRole('complementary', { name: w.pane.label });
    const stage = pane.locator('.facsimile-stage');
    await expect(pane.getByRole('button', { name: w.facsimile.controls.zoomIn })).toBeEnabled();

    // Magnified by the wheel, and drawn up to see further down.
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120);
    await expect.poll(async () => (await place(page, id))?.whole).toBe(false);
    await page.waitForTimeout(600);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 150, { steps: 8 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForTimeout(1200);
    const first = (await place(page, id))!;
    expect(first.image).toContain('/1r/');
    expect(first.top).toBeGreaterThan(0.1);
    await shot(page, 'image-1r');

    // The next page: as large, as far from the left, from its top.
    await goTo(page, '1v');
    await page.waitForTimeout(800);
    await shot(page, 'image-1v');
    await pane.getByRole('tab', { name: w.pane.history }).click();
    const second = (await place(page, id))!;
    expect(second.image).toContain('/1v/');
    expect(second.width).toBeCloseTo(first.width, 3);
    expect(second.left).toBeCloseTo(first.left, 3);
    expect(second.top).toBeCloseTo(0, 3);

    // Back from the history the image stands as it was left; so it does on the next visit.
    await pane.getByRole('tab', { name: w.pane.facsimile }).click();
    await expect(pane.getByRole('button', { name: w.facsimile.controls.zoomIn })).toBeEnabled();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 100, { steps: 8 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForTimeout(1200);
    const left = (await place(page, id))!;
    expect(left.top).toBeGreaterThan(0.05);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(pane.getByRole('button', { name: w.facsimile.controls.zoomIn })).toBeEnabled();
    await pane.getByRole('tab', { name: w.pane.history }).click();
    const again = (await place(page, id))!;
    expect(again.image).toBe(left.image);
    expect(again.width).toBeCloseTo(left.width, 2);
    expect(again.top).toBeCloseTo(left.top, 2);
    await pane.getByRole('tab', { name: w.pane.facsimile }).click();

    // Fit the Page brings back the whole page, and the next page then comes whole.
    await pane.getByRole('button', { name: w.facsimile.controls.fit }).click();
    await expect.poll(async () => (await place(page, id))?.whole).toBe(true);
    await goTo(page, '2r');
    await page.waitForTimeout(800);
    await pane.getByRole('tab', { name: w.pane.history }).click();
    expect(await place(page, id)).toMatchObject({ whole: true });
  });

  test('the text of another page is shown from its first line, and the other form where one was', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await transcript('Versus', paged({ '1r': verses('α'), '1v': verses('β') }), true);
    await open(page, id);
    const scroller = page.locator('.cm-scroller');
    const top = () => scroller.evaluate((el) => el.scrollTop);

    // Down the page, the caret somewhere else; then the other form.
    await page.locator('.cm-line').first().click();
    await scroller.evaluate((el) => (el.scrollTop = 700));
    await page.waitForTimeout(300);
    const before = await top();
    await page.getByRole('button', { name: w.form.read, exact: true }).click();
    await page.waitForTimeout(300);
    expect(Math.abs((await top()) - before)).toBeLessThan(4);
    await page.getByRole('button', { name: w.form.written, exact: true }).click();
    await page.waitForTimeout(300);
    expect(Math.abs((await top()) - before)).toBeLessThan(4);

    await goTo(page, '1v');
    await expect(page.locator('.cm-line').first()).toContainText('β στίχος 1');
    await page.waitForTimeout(300);
    expect(await top()).toBe(0);
  });
});

test.describe('deleting and pasting', () => {
  test('the space and the comma of a deleted word are put right when the caret has gone', async ({
    page,
  }) => {
    const id = await transcript('Delere', paged({ '1r': 'πάντας λυ, ἀλλʼ ἐγώ\nτοὺς μὲν δὲ' }));
    await open(page, id);
    const line = page.locator('.cm-content .cm-line');

    // The word goes; while the caret stands there nothing moves, and another can be typed.
    await word(page, 'λυ,').dblclick();
    await page.keyboard.press('Delete');
    await expect(line.first()).toHaveText('πάντας , ἀλλʼ ἐγώ');
    await line.nth(1).click();
    await expect(line.first()).toHaveText('πάντας, ἀλλʼ ἐγώ');
    await word(page, 'μὲν').dblclick();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Home');
    await expect(line.nth(1)).toHaveText('τοὺς δὲ');
    await saved(page);
    expect((await stored(id)).written).toBe('πάντας, ἀλλʼ ἐγώ\nτοὺς δὲ');

    // Each is one step back.
    await page.keyboard.press('Control+z');
    await expect(line.nth(1)).toHaveText('τοὺς μὲν δὲ');
    await page.keyboard.press('Control+z');
    await expect(line.first()).toHaveText('πάντας λυ, ἀλλʼ ἐγώ');
    await saved(page);
    expect((await stored(id)).written).toBe('πάντας λυ, ἀλλʼ ἐγώ\nτοὺς μὲν δὲ');
  });

  test('after a paste the caret stands behind what was pasted', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const id = await transcript('Movere', paged({ '1r': 'μὲν οὖν ἐγώ\nτοὺς δὲ' }));
    await open(page, id);
    const line = page.locator('.cm-content .cm-line');
    await word(page, 'οὖν').dblclick();
    await page.keyboard.press('Control+x');
    await line.nth(1).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' ');
    await page.keyboard.press('Control+v');
    await expect(line.nth(1)).toHaveText('τοὺς δὲ οὖν');
    await expect(line.first()).toHaveText('μὲν ἐγώ');
    await page.keyboard.type(' καὶ');
    await expect(line.nth(1)).toHaveText('τοὺς δὲ οὖν καὶ');
    await saved(page);
    expect((await stored(id)).written).toBe('μὲν ἐγώ\nτοὺς δὲ οὖν καὶ');
  });

  test('a word deleted in the normalized text is said to be gone from the diplomatic', async ({
    page,
  }) => {
    const text = paged({ '1r': 'παντας λυ, αλλ' });
    (text.items[1] as Token).norm = 'πάντας';
    (text.items[2] as Token).norm = 'Λυ,';
    const id = await transcript('Formae', text, true);
    await open(page, id);
    await page.getByRole('button', { name: w.form.read, exact: true }).click();
    await word(page, 'Λυ,').dblclick();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Home');
    await expect(page.locator('.cm-line').first()).toHaveText('πάντας, αλλ');
    await expect(page.getByRole('status').first()).toContainText(w.form.deleted(['λυ']));
    await shot(page, 'deleted-in-both');
    await saved(page);
    expect(await stored(id)).toEqual({ written: 'παντας, αλλ', read: 'πάντας, αλλ' });
    await page.keyboard.press('Control+z');
    await saved(page);
    expect(await stored(id)).toEqual({ written: 'παντας λυ, αλλ', read: 'πάντας Λυ, αλλ' });
  });
});

test.describe('bringing a text in', () => {
  const lines = (from: number, n: number) =>
    Array.from({ length: n }, (_, i) => `στίχος μακρὸς ὁ ${from + i}`).join('\n');

  /** The window with Plain Text shown: its tab, and the window. */
  async function openImport(page: Page): Promise<{ dialog: Locator; panel: Locator }> {
    await page.getByRole('button', { name: w.tools.label, exact: true }).click();
    await page.getByRole('menuitem', { name: w.tools.import }).click();
    const dialog = page.getByRole('dialog', { name: w.importer.title });
    await dialog.getByRole('tab', { name: w.importer.tabs.text }).click();
    return { dialog, panel: dialog.getByRole('tabpanel', { name: w.importer.tabs.text }) };
  }

  test('the lines are shown with the labels they will get, and the import leads to them', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await transcript('Importare', { items: [] });
    await open(page, id);
    await goTo(page, '1v');

    let { dialog, panel } = await openImport(page);
    const field = (label: string) => panel.getByLabel(label, { exact: true });
    await expect(field(w.importer.placement)).toHaveValue('unplaced');
    await expect(panel.getByText(w.importer.placementHint)).toBeVisible();
    await field(w.importer.text.text).fill(lines(1, 8));
    await expect(dialog.getByText('8 lines', { exact: true })).toBeVisible();
    await field(w.workField.label).selectOption({ label: w.workField.option(workTitle, null) });
    // An empty transcript begins with the work.
    await expect(field(w.importer.text.start)).toHaveValue('1');
    await expect(dialog.getByText('8 lines, 1 to 8', { exact: true })).toBeVisible();
    await shot(page, 'import-labels');
    await dialog.getByRole('button', { name: w.importer.run, exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // Staging, with the image of the page one came from beside it, and that page proposed.
    await expect(page.getByRole('button', { name: w.pages.choose })).toContainText(
      w.pages.unplaced,
    );
    await expect(page.locator('.cm-line').first()).toHaveText('στίχος μακρὸς ὁ 1');
    await expect(page.locator('.cm-content')).toBeFocused();
    await page.keyboard.press('Shift+End');
    await expect(page.getByRole('button', { name: w.move.to('1v'), exact: true })).toBeVisible();
    await shot(page, 'import-staging');

    // The next text goes on from there, whatever was typed last; what is there already is said.
    ({ dialog, panel } = await openImport(page));
    await field(w.importer.text.text).fill(lines(9, 4));
    await expect(field(w.importer.text.start)).toHaveValue('9');
    await field(w.importer.text.start).fill('7');
    await expect(dialog.getByText('4 lines, 7 to 10', { exact: true })).toBeVisible();
    await expect(
      dialog.getByText(w.importer.text.there([{ first: '7', last: '8' }]), { exact: true }),
    ).toBeVisible();
    await shot(page, 'import-there');
    await dialog.getByRole('button', { name: w.importer.cancel, exact: true }).click();
    ({ dialog, panel } = await openImport(page));
    await field(w.importer.text.text).fill(lines(9, 40));
    await expect(field(w.importer.text.start)).toHaveValue('9');
    await dialog.getByRole('button', { name: w.importer.run, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.cm-line').filter({ hasText: 'ὁ 9' }).first()).toBeInViewport();
    await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(page.locator('.cm-segment-label').last()).toHaveText('48');
  });

  test('a verse that runs over several lines is one line and one segment', async ({ page }) => {
    test.setTimeout(60_000);
    const id = await transcript('Antilabe', { items: [] });
    await open(page, id);
    const play = [
      'τί δʼ ἐστὶν ὦ φίλη Λυσιστράτη, σὺ δʼ ἄρα',
      'A line that is not of the text at all.',
      'ἐφʼ ὅ τι ποθʼ ἡμᾶς τὰς γυναῖκας συγκαλεῖς;',
      'τί τὸ πρᾶγμα; πηλίκον τι;',
      'μέγα.',
      'μῶν καὶ παχύ;',
      'καὶ νὴ Δία παχύ.',
      'κᾆτα πῶς οὐχ ἥκομεν;',
      'οὐχ οὗτος ὁ τρόπος· ταχὺ γὰρ ἂν ξυνήλθομεν.',
      'αὐταῖς.',
      'ἀλλʼ ἔστιν ὑπʼ ἐμοῦ πρᾶγμʼ ἀνεζητημένον',
    ];
    const { dialog, panel } = await openImport(page);
    const field = (label: string) => panel.getByLabel(label, { exact: true });
    await field(w.importer.text.text).fill(play.join('\n'));
    await field(w.workField.label).selectOption({ label: w.workField.option(workTitle, null) });
    await field(w.importer.text.start).fill('21');
    await expect(dialog.getByText('11 lines, 21 to 31', { exact: true })).toBeVisible();

    // The lines that look like parts of a verse are joined, for one to put right.
    await dialog.getByRole('checkbox', { name: w.importer.text.overLines }).check();
    const list = dialog.getByRole('list', { name: w.importer.text.asNumbered });
    const numbers = list.getByRole('button');
    await expect(numbers).toHaveText(['21', '22', '23', '24', '', '', '25', '', '26', '27', '28']);
    await expect(dialog.getByText('8 segments, 21 to 28', { exact: true })).toBeVisible();
    await numbers.nth(9).click();
    await expect(dialog.getByText('7 segments, 21 to 27', { exact: true })).toBeVisible();
    await expect(dialog.getByText('7 lines, 21 to 27', { exact: true })).toBeVisible();
    await list.scrollIntoViewIfNeeded();
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await shot(page, `import-verses-${theme}`);
    }
    await page.setViewportSize({ width: 1024, height: 768 });
    await list.scrollIntoViewIfNeeded();
    await shot(page, 'import-verses-dark-1024');
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await shot(page, 'import-verses-light-1024');

    // The line that is not of the text is taken out; what was said of another stays with it.
    await field(w.importer.text.text).fill(play.filter((_, i) => i !== 1).join('\n'));
    await expect(numbers).toHaveText(['21', '22', '23', '', '', '24', '', '25', '', '26']);
    await dialog.getByRole('button', { name: w.importer.run, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.cm-segment-label')).toHaveText([
      '21',
      '22',
      '23',
      '24',
      '25',
      '26',
    ]);
    expect((await stored(id)).written.split('\n').slice(2, 4)).toEqual([
      'τί τὸ πρᾶγμα; πηλίκον τι; μέγα. μῶν καὶ παχύ;',
      'καὶ νὴ Δία παχύ. κᾆτα πῶς οὐχ ἥκομεν;',
    ]);
  });
});

test.describe('the row over a selection', () => {
  const row = (page: Page) => page.getByRole('toolbar', { name: w.toolbar.label });

  async function shootThemes(page: Page, name: string) {
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await page.waitForTimeout(250);
      await shot(page, `${name}-${theme}`);
    }
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  }

  test('stands above the words, moves with the text, and goes when they are out of sight', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const id = await transcript('Ordo', paged({ '1r': verses('α') }), true);
    await open(page, id);
    const lines = page.locator('.cm-content .cm-line');
    const box = async (locator: Locator) => (await locator.boundingBox())!;

    await lines.nth(6).getByText('στίχος').dblclick();
    await expect(row(page)).toBeVisible();
    const above = await box(row(page));
    const word = await box(lines.nth(6).getByText('στίχος'));
    expect(above.y + above.height).toBeLessThanOrEqual(word.y + 1);
    expect(above.y + above.height).toBeGreaterThan(word.y - 12);
    // One row, about a line high.
    expect(above.height).toBeLessThan(40);
    await shootThemes(page, 'row');

    // It moves with the text, and is gone while the words are out of sight.
    const scroller = page.locator('.cm-scroller');
    await scroller.evaluate((el) => (el.scrollTop = 60));
    await expect
      .poll(async () => Math.round((await box(row(page))).y - above.y))
      .toBeGreaterThanOrEqual(-61);
    expect(Math.round((await box(row(page))).y - above.y)).toBeLessThanOrEqual(-59);
    await scroller.evaluate((el) => (el.scrollTop = 900));
    await expect(row(page)).toHaveCount(0);
    await scroller.evaluate((el) => (el.scrollTop = 0));
    await expect(row(page)).toBeVisible();

    // In the first line there is room above it in the pane.
    await lines.first().getByText('στίχος').dblclick();
    const first = await box(lines.first().getByText('στίχος'));
    await expect
      .poll(async () => (await box(row(page))).y + above.height)
      .toBeLessThanOrEqual(first.y + 1);
    expect((await box(row(page))).y).toBeGreaterThanOrEqual((await box(scroller)).y);
    // A window of 1024 points, in which the page is opened: still one row.
    await page.setViewportSize({ width: 1024, height: 768 });
    await open(page, id);
    await lines.nth(6).getByText('στίχος').dblclick();
    await expect(row(page)).toBeVisible();
    expect((await box(row(page))).height).toBeLessThan(40);
    await shootThemes(page, 'row-1024');
  });

  test('has the marks in a list that says what each is for', async ({ page }) => {
    test.setTimeout(60_000);
    const id = await transcript('Notae', paged({ '1r': 'καὶ σύ γʼ\nὦ Λυσιστράτη τί' }), true);
    await open(page, id);
    const button = row(page).getByRole('button', { name: w.marks.label, exact: true });
    const mark = (label: string) =>
      page.getByRole('menuitemcheckbox', { name: new RegExp(`^${label}`) });
    await word(page, 'Λυσιστράτη').dblclick();
    await button.click();
    // Neither what an editor supplies nor what he would leave out; Abbreviation… comes last.
    await expect(page.getByRole('menuitemcheckbox')).toHaveCount(w.marks.kinds.length + 1);
    await expect(mark('Unclear')).toContainText('Ctrl+Shift+U');
    await mark('Unclear').click();
    await expect(page.locator('.cm-content')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Shift+d');
    await button.click();
    await expect(mark('Unclear')).toHaveAttribute('aria-checked', 'true');
    await expect(mark('Deleted')).toHaveAttribute('aria-checked', 'true');
    await expect(mark('Added')).toHaveAttribute('aria-checked', 'false');
    await shootThemes(page, 'marks');
    // The Escape that closes the list leaves the row; ticked again, a mark is taken away.
    await page.keyboard.press('Escape');
    await expect(mark('Unclear')).toHaveCount(0);
    await expect(row(page)).toBeVisible();
    await button.click();
    await mark('Unclear').click();
    await page.keyboard.press('ControlOrMeta+Shift+s');
    await saved(page);
    const marks = async () =>
      (await tokens(id)).flatMap((t) => (t.marks ?? []).map((m) => `${t.form} ${m.kind}`));
    expect(await marks()).toEqual(['Λυσιστράτη del']);

    // Joining the line with the next is among the tools; the variant is removed in its window.
    await page.keyboard.press('Escape');
    await word(page, 'γʼ').click();
    await page.getByRole('button', { name: w.tools.label, exact: true }).click();
    await page.getByRole('menuitem', { name: w.tools.join }).click();
    await word(page, 'σύ').dblclick();
    const variant = row(page).getByRole('button', { name: w.toolbar.variant, exact: true });
    await variant.click();
    const dialog = page.getByRole('dialog', { name: w.variant.title });
    await dialog.getByLabel(w.variant.reading).fill('σοί');
    await dialog.getByRole('button', { name: w.variant.save, exact: true }).click();
    await saved(page);
    expect(await marks()).toEqual(['σύ variant', 'Λυσιστράτη del']);
    expect((await tokens(id)).find((t) => t.joinNext)?.form).toBe('γʼ');
    await variant.click();
    await dialog.getByRole('button', { name: w.variant.remove }).click();
    await expect(dialog).toHaveCount(0);
    await saved(page);
    expect(await marks()).toEqual(['Λυσιστράτη del']);
  });
});

test.describe('a correction', () => {
  const row = (page: Page) => page.getByRole('toolbar', { name: w.toolbar.label });

  test('is entered as whole words in one window, by one hand, and is one step back', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const id = await transcript('Correctio', paged({ '1r': 'πρὶν ἐλθεῖν. τί δʼ\nὦ Λυσιστράτη' }));
    // The word has a box on the image, which both words are then in.
    const corrected = (await tokens(id))[1]!;
    const { db, pool } = createDatabase(DATABASE_URL);
    await db.insert(zones).values({
      id: newId(),
      transcriptionId: id,
      pageId: pageIds['1r']!,
      geometry: { rect: { x: 0.2, y: 0.1, w: 0.1, h: 0.05 } },
      tokenIds: [corrected.id],
    });
    await open(page, id);
    const line = page.locator('.cm-content .cm-line').first();
    const dialog = page.getByRole('dialog', { name: w.correction.title });
    const first = dialog.getByLabel(w.correction.first, { exact: true });
    const second = dialog.getByLabel(w.correction.second, { exact: true });
    const place = dialog.getByLabel(w.correction.place, { exact: true });
    const save = dialog.getByRole('button', { name: w.correction.save, exact: true });

    // Both fields begin with the word, without its stop; the first is typed over, and Enter saves.
    await word(page, 'ἐλθεῖν.').dblclick();
    await row(page).getByRole('button', { name: w.toolbar.correction }).click();
    await expect(first).toBeFocused();
    await expect(first).toHaveValue('ἐλθεῖν');
    await expect(second).toHaveValue('ἐλθεῖν');
    await expect(save).toBeDisabled();
    await page.keyboard.type('ἐνθεῖν');
    // Where the word added stands is not stated unless it is chosen.
    await expect(place).toHaveValue('');
    await place.selectOption('above');
    await dialog.getByLabel(w.correction.hand).selectOption({ label: 'm2' });
    await expect(save).toBeEnabled();
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      await page.waitForTimeout(250);
      await shot(page, `correction-${theme}`);
    }
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.setViewportSize({ width: 1024, height: 768 });
    await shot(page, 'correction-1024');
    await page.setViewportSize({ width: 1440, height: 900 });
    await first.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(line).toHaveText('πρὶν ἐνθεῖν ἐλθεῖν. τί δʼ');
    await expect(row(page)).toHaveCount(0);
    await expect(page.locator('.cm-content')).toBeFocused();
    await saved(page);
    const hand = 'hand-2';
    const marks = async () =>
      (await tokens(id))
        .slice(0, 4)
        .map((t) =>
          (t.marks ?? []).map((m) =>
            [m.kind, m.attrs?.hand, m.attrs?.place].filter(Boolean).join(' '),
          ),
        );
    expect(await marks()).toEqual([
      [],
      ['subst', `del ${hand}`],
      ['subst', `add ${hand} above`],
      [],
    ]);
    expect((await tokens(id))[2]!.id).toBe(corrected.id);
    const boxed = async () =>
      (await db.select().from(zones).where(eq(zones.transcriptionId, id)))[0]!.tokenIds.length;
    await expect.poll(boxed).toBe(2);

    // Pointed at, either says what was corrected to what, and by whom.
    await word(page, 'ἐνθεῖν').hover();
    await expect(page.locator('.cm-varians-tooltip')).toHaveText(
      'ἐνθεῖν corrected to ἐλθεῖν above the linehand m2',
    );
    await shot(page, 'correction-tip');

    // The next correction begins with the same hand; the first opens again with both fields filled.
    await word(page, 'Λυσιστράτη').dblclick();
    await row(page).getByRole('button', { name: w.toolbar.correction }).click();
    await expect(dialog.getByLabel(w.correction.hand)).toHaveValue(hand);
    await expect(place).toHaveValue('');
    await dialog.getByRole('button', { name: w.correction.cancel, exact: true }).click();
    // The row stands over the line above until it is sent away.
    await expect(row(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await word(page, 'ἐνθεῖν').dblclick();
    await row(page).getByRole('button', { name: w.toolbar.correction }).click();
    await expect(first).toHaveValue('ἐνθεῖν');
    await expect(second).toHaveValue('ἐλθεῖν');
    await expect(place).toHaveValue('above');
    // A word only deleted has no place, and the window says so while one is chosen.
    const notKept = dialog.getByText(w.correction.placeNotKept);
    await expect(notKept).toBeHidden();
    await second.fill('');
    await expect(notKept).toBeVisible();
    await shot(page, 'correction-place-not-kept');
    await second.fill('ἐλθεῖν');
    await expect(notKept).toBeHidden();
    // Emptied, it leaves a plain addition.
    await first.fill('');
    await save.click();
    await expect(line).toHaveText('πρὶν ἐλθεῖν. τί δʼ');
    await saved(page);
    expect((await marks())[1]).toEqual([`add ${hand} above`]);
    await word(page, 'ἐλθεῖν').hover();
    await expect(page.locator('.cm-varians-tooltip')).toHaveText('added above the linehand m2');

    // One step back each.
    await page.keyboard.press('Control+z');
    await expect(line).toHaveText('πρὶν ἐνθεῖν ἐλθεῖν. τί δʼ');
    await page.keyboard.press('Control+z');
    await expect(line).toHaveText('πρὶν ἐλθεῖν. τί δʼ');
    await saved(page);
    expect(await marks()).toEqual([[], [], [], []]);
    await pool.end();
  });
});

test('an abbreviation says what it stands for, where a diplomatic form is kept', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const row = page.getByRole('toolbar', { name: w.toolbar.label });
  const mark = row.getByRole('button', { name: w.marks.label, exact: true });
  const item = page.getByRole('menuitemcheckbox', { name: new RegExp(w.marks.abbreviation) });

  // Without a diplomatic form there is nothing to mark, by the list or by the key.
  const plain = await transcript('Compendia lecta', paged({ '1r': 'περὶ πράγματος' }));
  await open(page, plain);
  await word(page, 'πράγματος').dblclick();
  await mark.click();
  await expect(page.getByRole('menuitemcheckbox')).toHaveCount(w.marks.kinds.length);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Shift+b');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const id = await transcript('Compendia', paged({ '1r': 'περὶ πράγματος, καὶ' }), true);
  await open(page, id);
  const dialog = page.getByRole('dialog', { name: w.abbreviation.title });
  const written = dialog.getByLabel(w.abbreviation.written, { exact: true });
  await word(page, 'πράγματος,').dblclick();
  await mark.click();
  await item.click();
  // The field has the focus, also from the list; the letters are typed and Enter saves.
  await expect(written).toBeFocused();
  await expect(written).toHaveValue('πράγματος');
  await page.keyboard.type('πράγμ');
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.waitForTimeout(250);
    await shot(page, `abbreviation-${theme}`);
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.setViewportSize({ width: 1024, height: 768 });
  await shot(page, 'abbreviation-1024');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await saved(page);
  expect(await stored(id)).toEqual({ written: 'περὶ πράγμ, καὶ', read: 'περὶ πράγματος, καὶ' });
  expect((await tokens(id))[1]!.marks).toEqual([
    { kind: 'abbr', attrs: { expan: 'πράγματος' }, from: 0, to: 5 },
  ]);

  // A sign for a whole word, by the key; ticked in the list afterwards, and taken away in the window.
  await word(page, 'καὶ').dblclick();
  await page.keyboard.press('Control+Shift+b');
  await written.fill('');
  await dialog.getByRole('button', { name: w.abbreviation.save, exact: true }).click();
  await saved(page);
  expect((await tokens(id))[2]).toMatchObject({
    form: 'καὶ',
    marks: [{ kind: 'abbr', attrs: { expan: 'καὶ', symbol: true } }],
  });
  await word(page, 'πράγμ,').dblclick();
  await mark.click();
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'marks-abbreviation');
  await item.click();
  await expect(written).toHaveValue('πράγμ');
  await dialog.getByRole('button', { name: w.abbreviation.remove }).click();
  await saved(page);
  expect((await tokens(id))[1]!.marks ?? []).toEqual([]);

  // The pair is proposed the next time the word is written so.
  await page.locator('.cm-line').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' πράγμ');
  await expect(page.getByText(w.status.proposals(1))).toBeVisible();
});

test('an address that asks for a window opens it', async ({ page }) => {
  const id = await transcript('Fenestra', paged({ '1r': 'χαῖρε' }));
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  for (const [asked, title] of [
    ['settings', w.settings.title],
    ['copy', r.copy.transcriptionTitle],
  ] as const) {
    await page.goto(`/transcriptions/${id}?${asked}=1`);
    await expect(page.getByRole('dialog', { name: title })).toBeVisible();
    await expect(page).toHaveURL(`/transcriptions/${id}`);
  }
  expect(failures).toEqual([]);
});
