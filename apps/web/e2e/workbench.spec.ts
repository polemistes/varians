/**
 * The transcription workbench as one works in it, page after page: the image
 * keeps its magnification from one page to the next, which opens at its top,
 * and stands as it was left when one comes back; the text of another page is
 * shown from its first line, and the other form of a page from where it was.
 * Screenshots go to SHOTS_DIR (or E2E_SHOTS) when one is set.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SCHEME_PRESETS, fromText, newId, type Item, type Stream } from '@varians/core';
import {
  createDatabase,
  pages as pagesTable,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
} from '@varians/db';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { imageKey } from '../src/lib/workbench/keys';
import type { KeptPlace } from '../src/lib/facsimile/place';
import { s } from '../src/lib/strings/en';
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
