/**
 * A play in verse, in the reader and in the editor, with its speakers in the
 * margin and a witness whose pages have images. The edition is made here, of
 * twelve segments, one to a line, in three witnesses:
 *
 * - R stands on two pages, 1r (segments 1 to 6) and 1v (7 to 12), each with
 *   an uploaded image.
 * - V has the same text but for one word in 1.1, one in 1.9, two in 1.5 that
 *   are the edition's in another form, and two in 1.11 that are others; and
 *   no pages.
 * - P has no transcript.
 *
 * The facsimile, in the reader's panel and in the editor's pane, is asked for
 * once for each page it shows, also where the words are loaded already. A
 * conjecture saved without a proposer names none, anywhere. A speaker's name
 * has room in the margin at every size of the text, and the lines of verse
 * stand at one distance from one another. The first word of a segment that
 * begins inside a line can be deleted in either editor, and the segment then
 * begins with its next word. A window opens with the focus on its first field
 * and has its buttons in view. The edition editor fills the window and never
 * slides up under it. The reader's panels share the height of a wide window,
 * each scrolling under its head, and in the sheet of a small one the panel
 * opened last is brought into view.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import {
  SCHEME_PRESETS,
  fromText,
  newId,
  segmentRuns,
  type Item,
  type Stream,
  type Token,
} from '@varians/core';
import {
  conjectures,
  createDatabase,
  editionSigla,
  editions,
  pages as pagesTable,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
  type Database,
} from '@varians/db';
import { asc, eq, inArray } from 'drizzle-orm';
import { reader as rd } from '../src/lib/strings/reader';
import { editor as ed } from '../src/lib/strings/editor';
import { s } from '../src/lib/strings/en';
import { workbench as wb } from '../src/lib/strings/workbench';
import { replaceContent } from '../src/lib/server/documents/service.ts';
import { publishTranscription } from '../src/lib/server/publish.ts';
import { DEFAULT_CONVENTIONS } from '../src/lib/server/seed/sample.ts';
import { resolveLabels, schemeOfWork } from '../src/lib/server/segments.ts';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `play-${stamp}@example.org`;
const password = 'a long enough password';
const WORK = `play-work-${stamp}`;
const EDITION = `play-edition-${stamp}`;
const SLUGS = ['r', 'v', 'p'].map((x) => `play-${x}-${stamp}`);
// Where the screenshots are written: Playwright's own folder of results, which is not tracked.
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots/reader-play';

const LINES = [
  'ἀλλʼ εἴ τις ἐς βακχεῖον αὐτὰς ἐκάλεσεν',
  'ἢ ʼς Πανὸς ἢ ʼπὶ Κωλιάδʼ ἢ ʼς Γενετυλλίδος',
  'οὐδʼ ἂν διελθεῖν ἦν ἂν ὑπὸ τῶν τυμπάνων',
  'νῦν δʼ οὐδεμία πάρεστιν ἐνταυθοῖ γυνή',
  'πλὴν ἥ γʼ ἐμὴ κωμῆτις ἥδʼ ἐξέρχεται',
  'χαῖρʼ ὦ Καλονίκη',
  'καὶ σύ γʼ ὦ Λυσιστράτη',
  'τί συντετάραξαι μὴ σκυθρώπαζʼ ὦ τέκνον',
  'οὐ γὰρ πρέπει σοι τοξοποιεῖν τὰς ὀφρῦς',
  'ἀλλʼ ὦ Καλονίκη κάομαι τὴν καρδίαν',
  'καὶ πόλλʼ ὑπὲρ ἡμῶν τῶν γυναικῶν ἄχθομαι',
  'ὁτιὴ παρὰ μὲν τοῖς ἀνδράσιν νενομίσμεθα',
];
const LABELS = LINES.map((_, k) => `1.${k + 1}`);
/** Who speaks from a line on, in the edition. */
const SPEAKERS: Record<number, string> = {
  0: 'Λυσιστράτη',
  6: 'Καλονίκη',
  9: 'Λυσιστράτη',
};

/** A line as V has it. */
const inV = (line: string) =>
  line
    .replace('βακχεῖον', 'καπηλεῖον')
    .replace('ὀφρῦς', 'ῥῖνας')
    .replace('κωμῆτις ἥδʼ', 'κωμῆτης ἥδε')
    .replace('γυναικῶν ἄχθομαι', 'ἀνδρῶν ἥδομαι');

let db: Database;
let pool: ReturnType<typeof createDatabase>['pool'];
/** The transcript of R, whose pages have images. */
let transcriptOfR = '';

async function image(width: number) {
  const buffer = await sharp({
    create: { width, height: 300, channels: 3, background: { r: 230, g: 220, b: 190 } },
  })
    .png()
    .toBuffer();
  return { name: `scan-${width}.png`, mimeType: 'image/png', buffer };
}

async function build(page: Page, userId: string) {
  const schemeId = newId();
  await db.insert(referenceSchemes).values({
    id: schemeId,
    name: SCHEME_PRESETS[0]!.name,
    levels: SCHEME_PRESETS[0]!.scheme.levels,
    createdBy: userId,
  });
  const workId = newId();
  await db.insert(works).values({
    id: workId,
    slug: WORK,
    title: 'A play in the reader',
    schemeId,
    createdBy: userId,
  });
  const segments = await resolveLabels(db, await schemeOfWork(db, workId), LABELS);

  const sigla: { witnessId: string; transcriptionId: string | null; siglum: string }[] = [];
  /** R's words, line by line: the edition's are taken from them. */
  const wordsOfR: Token[][] = [];
  for (const [k, siglum] of ['R', 'V', 'P'].entries()) {
    const witnessId = newId();
    await db.insert(witnesses).values({
      id: witnessId,
      slug: SLUGS[k]!,
      siglum,
      name: `Codex ${siglum}`,
      createdBy: userId,
    });
    if (siglum === 'P') {
      sigla.push({ witnessId, transcriptionId: null, siglum });
      continue;
    }
    let pageIds: string[] = [];
    if (siglum === 'R') {
      for (const [n, label] of ['1r', '1v'].entries()) {
        const response = await page.request.post(`/witnesses/${SLUGS[k]!}/pages?/upload`, {
          headers: { origin: 'http://localhost:4173' },
          multipart: { file: await image(400 + n), label },
        });
        expect(response.ok()).toBe(true);
      }
      pageIds = (
        await db
          .select({ id: pagesTable.id })
          .from(pagesTable)
          .where(eq(pagesTable.witnessId, witnessId))
          .orderBy(asc(pagesTable.position))
      ).map((row) => row.id);
      expect(pageIds).toHaveLength(2);
    }
    const items: Item[] = [];
    LINES.forEach((line, n) => {
      if (n % 6 === 0 && pageIds.length)
        items.push({ kind: 'break', id: newId(), type: 'page', pageId: pageIds[n / 6]! });
      else if (n > 0) items.push({ kind: 'break', id: newId(), type: 'line' });
      const text = siglum === 'V' ? inV(line) : line;
      const words = fromText(text, { lang: 'grc' });
      (words.items[0] as Token).segment = { segmentId: segments.get(LABELS[n]!)!.id };
      items.push(...words.items);
      if (siglum === 'R') wordsOfR.push(words.items as Token[]);
    });
    const transcriptionId = newId();
    await db.insert(transcriptions).values({
      id: transcriptionId,
      witnessId,
      name: 'The play',
      ownerId: userId,
      keepsWrittenForm: false,
    });
    await replaceContent(db, 'transcription', transcriptionId, userId, 0, { items }, 'seed');
    await publishTranscription(db, transcriptionId, userId);
    sigla.push({ witnessId, transcriptionId, siglum });
    if (siglum === 'R') transcriptOfR = transcriptionId;
  }

  const stream: Stream = { items: [] };
  LINES.forEach((line, n) => {
    if (n > 0) stream.items.push({ kind: 'break', id: newId(), type: 'line' });
    const segment = { segmentId: segments.get(LABELS[n]!)!.id };
    const words = fromText(line, { lang: 'grc' });
    (words.items as Token[]).forEach((token, k) => {
      const tokenIds = [wordsOfR[n]![k]!.id];
      token.source = { kind: 'witness', transcriptionId: transcriptOfR, tokenIds };
    });
    if (SPEAKERS[n])
      stream.items.push({
        kind: 'object',
        id: newId(),
        type: 'paratext',
        text: SPEAKERS[n]!,
        attrs: { type: 'speaker' },
        segment,
      });
    else (words.items[0] as Token).segment = segment;
    stream.items.push(...words.items);
  });
  const editionId = newId();
  await db.insert(editions).values({
    id: editionId,
    workId,
    slug: EDITION,
    title: 'A play, an edition',
    editors: ['Editor'],
    ownerId: userId,
    conventions: DEFAULT_CONVENTIONS,
  });
  await replaceContent(db, 'edition', editionId, userId, 0, stream, 'start');
  await db.insert(editionSigla).values(sigla.map((x, position) => ({ editionId, ...x, position })));
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  ({ db, pool } = createDatabase(DATABASE_URL));
  const page = await browser.newPage();
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Play Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!user) throw new Error('registration failed');
  await build(page, user.id);
  await page.close();
  mkdirSync(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  await db.delete(works).where(eq(works.slug, WORK));
  await db.delete(witnesses).where(inArray(witnesses.slug, SLUGS));
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (user) await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, user.id));
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

async function signIn(page: Page) {
  await page.goto('/login');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password).fill(password);
  await page.getByRole('button', { name: s.auth.logInAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}

async function openReader(page: Page) {
  await signIn(page);
  await page.goto(`/editions/${EDITION}?draft=1`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.reader [data-sites][role="button"]').first()).toBeVisible();
}

/** The requests for the zones and the image of a page of R, as they are sent, and the errors of the page. */
function watch(page: Page) {
  /** The queries of the requests for zones. */
  const asked: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === `/api/transcriptions/${transcriptOfR}/zones`) asked.push(url.search);
  });
  return { asked, errors };
}

/** The edition's text is saved, and the segments an edit touched are compared again. */
async function saved(page: Page) {
  await expect(page.locator('[aria-live=polite]').first()).toHaveText('Saved', { timeout: 15_000 });
  await expect(page.locator('.apparatus-band [aria-busy=true]')).toHaveCount(0, {
    timeout: 15_000,
  });
}

/** Long enough for a request sent by mistake to be seen. */
const settle = (page: Page) => page.waitForTimeout(500);

/** Where the ink of each line begins and ends: its label, its speaker, its first word. */
function places(page: Page) {
  return page.locator('.reader [data-line]').evaluateAll((lines) =>
    lines.map((line) => {
      const box = (selector: string) => {
        const element = line.querySelector(selector);
        if (!element?.textContent?.trim()) return null;
        const range = document.createRange();
        range.selectNodeContents(element);
        const { left, right, top } = range.getBoundingClientRect();
        return { left, right, top };
      };
      return {
        top: line.getBoundingClientRect().top,
        label: box('.label'),
        speaker: box('.speaker-margin'),
        word: box('.words [data-token]')!,
      };
    }),
  );
}

test('a speaker in the margin has room at every size of the text, and no line of verse stands apart', async ({
  page,
}) => {
  await openReader(page);
  for (const size of ['small', 'normal', 'large'] as const) {
    await page.setViewportSize({ width: 1300, height: 900 });
    await page.getByRole('button', { name: rd.toolbar.settings }).click();
    const sizes = page.getByRole('group', { name: rd.settings.textSize });
    await sizes.getByText(rd.settings.sizes[size], { exact: true }).click();
    await expect(sizes.getByLabel(rd.settings.sizes[size], { exact: true })).toBeChecked();
    await page.keyboard.press('Escape');
    for (const width of [1300, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const lines = await places(page);
      expect(lines).toHaveLength(LINES.length);
      const spoken = lines.filter((line) => line.speaker);
      expect(spoken).toHaveLength(Object.keys(SPEAKERS).length);
      for (const { label, speaker, word } of spoken) {
        // Clear of the verse, and of the number before it.
        expect(speaker!.right).toBeLessThan(word.left - 6);
        if (label) expect(label.right).toBeLessThan(speaker!.left);
      }
      // The verses begin at one place, and where none of them runs on, at one distance.
      expect(new Set(lines.map((line) => Math.round(line.word.left))).size).toBe(1);
      if (width === 1300) {
        const steps = lines.slice(1).map((line, k) => line.top - lines[k]!.top);
        expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1);
      }
      await page.screenshot({ path: `${SHOTS}/speakers-${width}-${size}.png` });
    }
  }
});

test('the facsimile panel asks once for the page of words already loaded', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  const { asked, errors } = watch(page);
  await openReader(page);

  // The Witnesses panel on R loads its words; the facsimile is opened after them.
  await page.getByRole('button', { name: rd.toolbar.witnesses, exact: true }).click();
  await expect(page.locator('.reader-panels')).toContainText('βακχεῖον');
  await page.getByRole('button', { name: rd.toolbar.facsimile, exact: true }).click();
  const panel = page.getByRole('region', { name: rd.panels.facsimile });
  await expect(panel.getByText(rd.panels.page('1r'))).toBeVisible();
  await expect(panel.locator('canvas').first()).toBeVisible();
  await settle(page);
  expect(asked).toHaveLength(1);

  // A variant on the same page asks for nothing more; one on the next page asks for that page, once.
  const variant = (word: string) => page.locator('.reader .w.variant').filter({ hasText: word });
  await variant('βακχεῖον').click();
  await page.keyboard.press('Escape');
  await settle(page);
  expect(asked).toHaveLength(1);
  await variant('ὀφρῦς').click();
  await expect(panel.getByText(rd.panels.page('1v'))).toBeVisible();
  await settle(page);
  expect(asked).toHaveLength(2);
  await page.screenshot({ path: `${SHOTS}/facsimile.png` });
  expect(errors).toEqual([]);
});

test('the panels open share the height of the window, each with its head in view, and have named buttons', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 700 });
  await openReader(page);
  const names = [rd.toolbar.variants, rd.toolbar.witnesses, rd.toolbar.facsimile] as const;
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const panel = (name: string) =>
    page.locator('.reader-panels > section').filter({ has: button(rd.panels.close(name)) });
  /** The tops and the heights of the panels, and of their heads. */
  const boxes = async (open: readonly string[]) =>
    Promise.all(
      open.map(async (name) => ({
        panel: (await panel(name).boundingBox())!,
        head: (await panel(name).locator('.panel-header').boundingBox())!,
      })),
    );
  const open: string[] = [];
  for (const name of names) {
    await expect(button(name)).toHaveText(name);
    await button(name).click();
    await expect(button(name)).toHaveAttribute('aria-pressed', 'true');
    open.push(name);
    await expect(panel(name)).toBeVisible();
    const found = await boxes(open);
    const heights = found.map((box) => box.panel.height);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1);
    for (const { head } of found) expect(head.y + head.height).toBeLessThan(700);
  }
  await expect(panel(rd.toolbar.facsimile).locator('canvas').first()).toBeVisible();
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/panels-1300.png` });
  await page.emulateMedia({ colorScheme: 'dark' });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/panels-1300-dark.png` });
  await page.emulateMedia({ colorScheme: 'light' });

  // The list is longer than its share: it scrolls by itself, and its head stays where it was.
  const before = (await boxes(open))[0]!;
  const list = panel(rd.toolbar.variants);
  expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
  await list.hover();
  await page.mouse.wheel(0, 120);
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
  expect((await boxes(open))[0]!.head.y).toBeCloseTo(before.head.y, 0);
  expect((await boxes(open))[1]!.panel.y).toBeCloseTo((await boxes(open))[1]!.head.y, -1);

  // Where the window has no room for the names, the pictures stand alone and keep them.
  await page.setViewportSize({ width: 1100, height: 700 });
  for (const name of names) await expect(button(name).getByText(name)).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/panels-1100.png` });

  // In the sheet of a small window the panel opened last is brought into view.
  await page.setViewportSize({ width: 390, height: 800 });
  for (const name of names) await button(name).click();
  await expect(page.locator('.reader-panels')).toHaveCount(0);
  for (const name of [rd.toolbar.variants, rd.toolbar.facsimile, rd.toolbar.witnesses]) {
    await button(name).click();
    await expect(panel(name).locator('.panel-header')).toBeInViewport({ ratio: 0.9 });
    await settle(page);
    await page.screenshot({ path: `${SHOTS}/sheet-${name}.png` });
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test('the editor shows the text and the image of the witness chosen, each asked for once', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  const { asked, errors } = watch(page);
  await signIn(page);
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');
  const pane = page.locator('.witness-pane');
  await expect(pane).toContainText('βακχεῖον');

  // From a witness without a transcript back to R, its text is there again.
  const choose = pane.getByRole('combobox', { name: ed.witness.choose });
  await choose.selectOption('P');
  await expect(pane).toContainText(ed.witness.noTranscription);
  await choose.selectOption('R');
  await expect(pane).toContainText('βακχεῖον');

  await pane.getByRole('tab', { name: ed.witness.image }).click();
  await expect(pane.getByText('1r', { exact: true })).toBeVisible();
  await settle(page);
  expect(asked).toHaveLength(1);
  // On to the next page and back: one request for each page shown.
  await pane.getByRole('button', { name: ed.witness.nextPage }).click();
  await expect(pane.getByText('1v', { exact: true })).toBeVisible();
  await settle(page);
  expect(asked).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('a window opens with the focus on its first field and has its buttons in view, however long it is', async ({
  page,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`/transcriptions/${transcriptOfR}`);
  await page.waitForLoadState('networkidle');

  // The import window, with a text that is longer than the window.
  await page.getByRole('button', { name: wb.tools.label, exact: true }).click();
  await page.getByRole('menuitem', { name: wb.tools.import }).click();
  const importing = page.getByRole('dialog', { name: wb.importer.title });
  await expect(importing.locator('input[name=file][accept*=".tei"]')).toBeFocused();
  await importing.getByRole('tab', { name: wb.importer.tabs.text }).click();
  await importing.locator('textarea[name=text]').first().fill(LINES.concat(LINES).join('\n'));
  const run = importing.getByRole('button', { name: wb.importer.run, exact: true });
  await expect(run).toBeInViewport({ ratio: 1 });
  await expect(run).toBeEnabled();
  // Not cut off by the part of the window that scrolls, either.
  await run.click({ trial: true });
  await page.screenshot({ path: `${SHOTS}/import.png` });
  await importing.getByRole('button', { name: wb.importer.cancel }).click();
  await expect(importing).toHaveCount(0);

  // The window of a correction: what was first written, with its text selected.
  const text = page.locator('.cm-content');
  await text.getByText('πάρεστιν').dblclick();
  await page.getByRole('button', { name: wb.toolbar.correction }).click();
  const correction = page.getByRole('dialog', { name: wb.correction.title });
  const written = correction.getByLabel(wb.correction.first, { exact: true });
  await expect(written).toBeFocused();
  expect(await written.evaluate((el: HTMLInputElement) => el.selectionEnd)).toBe('πάρεστιν'.length);
  await correction.getByRole('button', { name: wb.correction.cancel }).click();
});

test('the edition editor fills the window and stays where it is as the variants are stepped through', async ({
  page,
}) => {
  await signIn(page);
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');
  const measures = () =>
    page.evaluate(() => {
      const root = document.scrollingElement!;
      return {
        over: root.scrollHeight - root.clientHeight,
        scrolled: root.scrollTop,
        below:
          window.innerHeight - document.querySelector('.workspace')!.getBoundingClientRect().bottom,
      };
    });
  expect(await measures()).toEqual({ over: 0, scrolled: 0, below: 0 });
  // The band made higher, and the variants stepped through.
  const splitter = page.getByRole('separator', { name: ed.workspace.resizeBand });
  await splitter.focus();
  for (let k = 0; k < 8; k++) await splitter.press('ArrowUp');
  for (let k = 0; k < 5; k++) {
    await page.locator('.cm-content').press('Alt+n');
    await settle(page);
  }
  await page.screenshot({ path: `${SHOTS}/editor-stepped.png` });
  expect(await measures()).toEqual({ over: 0, scrolled: 0, below: 0 });
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
});

test('the bar over a selection goes when the word selected is typed over without key strokes', async ({
  page,
}) => {
  await signIn(page);
  // As dictation, a character palette or the keyboard of a tablet puts text in: with no key released after it.
  const typeOver = (text: string) => page.keyboard.insertText(text);

  // The workbench, on R's first page.
  await page.goto(`/transcriptions/${transcriptOfR}`);
  await page.waitForLoadState('networkidle');
  const text = page.locator('.cm-content');
  await text.getByText('πάρεστιν').dblclick();
  const bar = page.getByRole('toolbar', { name: wb.toolbar.label });
  await expect(bar).toBeVisible();
  await typeOver('παρέσται');
  await expect(text).toContainText('παρέσται');
  await expect(bar).toHaveCount(0);

  // The edition's editor has the same text editor, under a bar of its own.
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');
  await text.getByText('πάρεστιν').dblclick();
  const marks = page.getByRole('toolbar', { name: ed.dialogs.insert.marks });
  await expect(marks).toBeVisible();
  // It stands above the words, over the line that has been dealt with.
  const [row, word] = [await marks.boundingBox(), await text.getByText('πάρεστιν').boundingBox()];
  expect(row!.y + row!.height).toBeLessThanOrEqual(word!.y + 2);
  await page.screenshot({ path: `${SHOTS}/bar-edition.png` });
  await typeOver('παρέσται');
  await expect(text).toContainText('παρέσται');
  await expect(marks).toHaveCount(0);
});

test('a conjecture saved without a proposer is credited to nobody', async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await signIn(page);
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');

  await page
    .locator('.cm-content .cm-line')
    .filter({ hasText: 'πάρεστιν' })
    .getByText('οὐδεμία')
    .dblclick();
  await page
    .getByRole('toolbar', { name: ed.dialogs.insert.marks })
    .getByRole('button', { name: ed.register })
    .click();
  const dialog = page.getByRole('dialog', { name: ed.conjecture.title });
  // The reading has the focus, before the kind that stands above it; it holds the editor's own word.
  await expect(dialog.getByLabel(ed.conjecture.reading, { exact: true })).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('οὐδαμῶς');
  // The field has the user's name to begin with; emptied, it stays empty.
  const proposer = dialog.getByLabel(ed.conjecture.proposer);
  await expect(proposer).toHaveValue('Play Tester');
  await proposer.fill('');
  await dialog.getByRole('button', { name: ed.conjecture.registerAdopt }).click();
  await expect(dialog).toBeHidden();
  const row = page.locator('.apparatus-band .row.edition').filter({ hasText: 'οὐδαμῶς' });
  await expect(row).toContainText(`${rd.variant.conjecture}, ${rd.variant.proposerNotNamed}`);
  await expect(row).not.toContainText('Play Tester');
  const [work] = await db.select({ id: works.id }).from(works).where(eq(works.slug, WORK));
  const recorded = await db
    .select({ reading: conjectures.reading, proposer: conjectures.proposer })
    .from(conjectures)
    .where(eq(conjectures.workId, work!.id));
  expect(recorded).toEqual([{ reading: 'οὐδαμῶς', proposer: null }]);

  // The reader says the same.
  await page.goto(`/editions/${EDITION}?draft=1`);
  await page.waitForLoadState('networkidle');
  await page.locator('.reader .w.variant').filter({ hasText: 'οὐδαμῶς' }).click();
  const window = page.getByRole('dialog', { name: rd.entry.title('1.4') });
  await expect(window.locator('.row.edition')).toContainText(
    `${rd.variant.conjecture}, ${rd.variant.proposerNotNamed}`,
  );
  await expect(window).not.toContainText(rd.variant.theEditor);
});

test('neighbouring words in another form are two variants, and a conjecture on one word of a wider variant takes that word', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await signIn(page);
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');
  const text = page.locator('.cm-content');
  const band = page.locator('.apparatus-band');
  const entry = (words: string) =>
    band.locator('.entry').filter({ has: page.getByRole('button', { name: words, exact: true }) });

  // Each of the two is the edition's word in another form: V's reading of the one is adopted without the other.
  await text.getByText('κωμῆτις').click();
  await expect(entry('κωμῆτις')).toHaveCount(1);
  await expect(entry('ἥδʼ')).toHaveCount(1);
  await entry('ἥδʼ').locator('button[title="Adopt"]').click();
  await expect(text).toContainText('κωμῆτις ἥδε ἐξέρχεται');

  // Two other words are one variant; the conjecture is on the one selected.
  await text.getByText('γυναικῶν').dblclick();
  await expect(entry('γυναικῶν ἄχθομαι')).toHaveCount(1);
  await page
    .getByRole('toolbar', { name: ed.dialogs.insert.marks })
    .getByRole('button', { name: ed.register })
    .click();
  const dialog = page.getByRole('dialog', { name: ed.conjecture.title });
  await expect(dialog).toContainText(/1\.11\s+γυναικῶν/);
  await expect(dialog).not.toContainText('ἄχθομαι');
  await dialog.getByLabel(ed.conjecture.reading, { exact: true }).fill('παρθένων');
  await dialog.getByRole('button', { name: ed.conjecture.registerOnly, exact: true }).click();
  await expect(dialog).toBeHidden();

  // It has an entry of its own beside the wider one, and is adopted for its own word.
  await expect(entry('γυναικῶν')).toContainText('παρθένων');
  await expect(entry('γυναικῶν ἄχθομαι')).not.toContainText('παρθένων');
  await page.screenshot({ path: `${SHOTS}/conjecture-on-one-word.png` });
  await entry('γυναικῶν').getByRole('button', { name: 'παρθένων' }).click();
  await expect(text).toContainText('ὑπὲρ ἡμῶν τῶν παρθένων ἄχθομαι');

  // A word typed by the editor is proposed as a conjecture against what the witness has for it alone.
  await text.getByText('ἄχθομαι').dblclick();
  await page.keyboard.type('ὀργίζομαι');
  await saved(page);
  await text.getByText('ὀργίζομαι').dblclick();
  await page.keyboard.press('Alt+c');
  await expect(dialog).toContainText(/1\.11\s+ἄχθομαι/);
  await expect(dialog.getByLabel(ed.conjecture.reading, { exact: true })).toHaveValue('ὀργίζομαι');
  await dialog.getByRole('button', { name: ed.conjecture.cancel }).click();
});

test('a segment that begins inside a line begins with its next word when its first is deleted, in both editors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await signIn(page);
  const [edition] = await db.select().from(editions).where(eq(editions.slug, EDITION));
  const documents = [
    { kind: 'transcription', id: transcriptOfR, address: `/transcriptions/${transcriptOfR}` },
    { kind: 'edition', id: edition!.id, address: `/editions/${EDITION}/edit` },
  ] as const;
  for (const { kind, id, address } of documents) {
    const read = async () => {
      const table = kind === 'edition' ? editions : transcriptions;
      const [row] = await db
        .select({ content: table.content, version: table.version })
        .from(table)
        .where(eq(table.id, id));
      return row!;
    };
    /** The words of the second and the third segment. */
    const segments = async () => {
      const { content } = await read();
      return segmentRuns(content)
        .slice(1, 3)
        .map((run) =>
          content.items
            .slice(run.from, run.to)
            .flatMap((item) => (item.kind === 'token' ? [item.form] : []))
            .join(' '),
        );
    };
    // 1.3 runs on in the line of 1.2.
    const { content, version } = await read();
    const third = content.items.findIndex((item) => item.kind === 'token' && item.form === 'οὐδʼ');
    const response = await page.request.post(`/api/documents/${kind}/${id}/ops`, {
      data: { fromVersion: version, ops: [{ t: 'delete', ids: [content.items[third - 1]!.id] }] },
    });
    expect(response.ok(), await response.text()).toBe(true);
    expect(await segments()).toEqual([LINES[1], LINES[2]]);

    await page.goto(address);
    await page.waitForLoadState('networkidle');
    await page.locator('.cm-content').getByText('οὐδʼ').dblclick();
    await page.keyboard.press('Delete');
    await expect.poll(segments).toEqual([LINES[1], LINES[2]!.replace('οὐδʼ ', '')]);
    await page.screenshot({ path: `${SHOTS}/segment-start-${kind}.png` });
    // And back, with the word itself.
    await page.locator('.cm-content').press('ControlOrMeta+z');
    await expect.poll(segments).toEqual([LINES[1], LINES[2]]);
  }
});
