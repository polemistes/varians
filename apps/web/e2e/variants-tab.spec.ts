/**
 * The tab Variants of the edition editor, over forty verses in three
 * witnesses, whose text is V's:
 *
 * - V writes ἐς ξυνουσίαν where R and G write εἰς συνουσίαν: two variants in
 *   every fourth verse from the first;
 * - R has a comma in every fourth verse from the second;
 * - G has another word in every fourth verse from the third;
 * - R has verse 8 before 7.
 *
 * Every variant is listed in the order of the text, of which only those in
 * view are drawn; the list is searched and filtered, and those ticked are kept
 * or marked minor together. The message says how many, and Undo takes back
 * that act and nothing else, not what another editor has judged since. An
 * entry goes to its variant as a step does, and the list follows the steps,
 * the adoptions and the typing. The keyboard finds it all, and its place is
 * not lost when entries go.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SCHEME_PRESETS, fromText, newId, type Item, type Token } from '@varians/core';
import {
  createDatabase,
  editionSigla,
  editionSiteKinds,
  editions,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
  type Database,
} from '@varians/db';
import { and, eq, inArray } from 'drizzle-orm';
import { s } from '../src/lib/strings/en';
import { editor as ed } from '../src/lib/strings/editor';
import { replaceContent } from '../src/lib/server/documents/service.ts';
import { DEFAULT_CONVENTIONS } from '../src/lib/server/seed/sample.ts';
import { resolveLabels, schemeOfWork } from '../src/lib/server/segments.ts';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `variants-${stamp}@example.org`;
const password = 'a long enough password';
const WORK = `variants-work-${stamp}`;
const SIGLA = ['V', 'R', 'G'] as const;
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots/variants-tab';
const t = ed.variants;

const VERSES = 40;
const LABELS = Array.from({ length: VERSES }, (_, k) => String(k + 1));
const PATTERN = [
  'ἐς ξυνουσίαν ἦλθον ἐγώ',
  'καὶ τὰ μύρα λέγω σοι',
  'τίνα δὴ τρόπον ἔχει',
  'ἀνδρῶν ἐπʼ ἀλλήλοισιν',
];
const verse = (k: number, siglum: (typeof SIGLA)[number]) => {
  const line = PATTERN[k % 4]!;
  if (siglum === 'V') return line;
  const both = line.replace('ἐς ξυνουσίαν', 'εἰς συνουσίαν');
  return siglum === 'R' ? both.replace('μύρα', 'μύρα,') : both.replace('τρόπον', 'τόπον');
};
/** Two in each of ten verses, one in each of twenty, and the order of 7 and 8. */
const ALL = 41;

let db: Database;
let pool: ReturnType<typeof createDatabase>['pool'];
let userId = '';
const helperId = newId();
let workId = '';
let segmentOf: Map<string, string>;
const transcripts: { id: string; witnessId: string; siglum: string }[] = [];
let wordsOfV: Token[][] = [];

/** A draft edition with V's text, of some of the verses. */
async function makeEdition(name: string, verses = VERSES): Promise<{ id: string; slug: string }> {
  const [id, slug] = [newId(), `variants-${name}-${stamp}`];
  const V = transcripts.find((x) => x.siglum === 'V')!;
  await db.insert(editions).values({
    id,
    workId,
    slug,
    title: `Variants, ${name}`,
    editors: ['Editor'],
    ownerId: userId,
    conventions: { ...DEFAULT_CONVENTIONS, lineation: 'verse' },
  });
  const items: Item[] = wordsOfV.slice(0, verses).flatMap((words, k) => [
    ...(k > 0 ? [{ kind: 'break', id: newId(), type: 'line' } as Item] : []),
    ...words.map((word) => ({
      ...word,
      id: newId(),
      source: { kind: 'witness' as const, transcriptionId: V.id, tokenIds: [word.id] },
    })),
  ]);
  await replaceContent(db, 'edition', id, userId, 0, { items }, 'start');
  await db.insert(editionSigla).values(
    transcripts.map((x, position) => ({
      editionId: id,
      witnessId: x.witnessId,
      transcriptionId: x.id,
      siglum: x.siglum,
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
  await page.getByLabel(s.auth.name).fill('Variants Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  await page.close();
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  userId = user!.id;
  await db
    .insert(users)
    .values({ id: helperId, email: `${helperId}@test`, name: 'Another Editor', passwordHash: 'x' });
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
    .values({ id: workId, slug: WORK, title: `Variants ${stamp}`, schemeId, createdBy: userId });
  const segments = await resolveLabels(db, await schemeOfWork(db, workId), LABELS);
  segmentOf = new Map([...segments].map(([label, segment]) => [label, segment.id]));
  for (const siglum of SIGLA) {
    const [witnessId, id] = [newId(), newId()];
    await db.insert(witnesses).values({
      id: witnessId,
      slug: `variants-${siglum.toLowerCase()}-${stamp}`,
      siglum,
      name: `Codex ${siglum}`,
      createdBy: userId,
    });
    await db
      .insert(transcriptions)
      .values({ id, witnessId, name: 'Verses', ownerId: userId, keepsWrittenForm: false });
    const order = LABELS.map((_, k) => k);
    if (siglum === 'R') order.splice(6, 2, 7, 6);
    const lines = order.map((k) => {
      const words = fromText(verse(k, siglum), { lang: 'grc' }).items as Token[];
      words[0]!.segment = { segmentId: segmentOf.get(LABELS[k]!)! };
      return words;
    });
    const items = lines.flatMap((words, n): Item[] => [
      ...(n > 0 ? [{ kind: 'break', id: newId(), type: 'line' } as Item] : []),
      ...words,
    ]);
    await replaceContent(db, 'transcription', id, userId, 0, { items }, 'seed');
    transcripts.push({ id, witnessId, siglum });
    if (siglum === 'V') wordsOfV = lines;
  }
});

test.afterAll(async () => {
  await db.delete(works).where(eq(works.slug, WORK));
  await db.delete(witnesses).where(
    inArray(
      witnesses.id,
      transcripts.map((x) => x.witnessId),
    ),
  );
  await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, userId));
  await db.delete(users).where(inArray(users.id, [userId, helperId]));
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
  await expect(page.locator('.cm-content .cm-line').first()).toBeVisible();
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const pane = (page: Page) => page.getByRole('region', { name: t.title });
const grid = (page: Page) => pane(page).getByRole('grid', { name: t.title });
const rows = (page: Page) => grid(page).getByRole('row');
/** An entry by its verse and the word of the edition it is on. */
const entry = (page: Page, name: string) =>
  rows(page).filter({ has: page.getByRole('checkbox', { name, exact: true }) });
const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const all = (page: Page) => pane(page).getByRole('checkbox', { name: /^Tick all / });
const search = (page: Page) => page.getByLabel(t.search);
const choose = (page: Page, which: string, option: string) =>
  pane(page).getByLabel(which, { exact: true }).selectOption(option);
const button = (page: Page, name: string) => pane(page).getByRole('button', { name, exact: true });
const message = (page: Page) => pane(page).getByRole('status');
const count = (page: Page) => page.getByText(/variants to review|Every variant reviewed/u);
const active = (page: Page) => page.locator('.apparatus-band [data-active]');

/** So many entries are listed, whatever is drawn of them. */
async function listed(page: Page, n: number) {
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(n));
  await expect(pane(page).getByText(t.listed(n), { exact: true })).toBeVisible();
}

/** A picture in the light theme and in the dark. */
async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  const before = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png` });
  }
  await page.evaluate((value) => {
    if (value === undefined) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
  }, before);
}

test('every variant is listed, searched, filtered, and judged together with those ticked', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('together');
  let asked = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/outline?readings')) asked++;
  });
  await openEditor(page, edition);
  await expect(page.getByRole('tab').first()).toHaveText(t.title);
  await expect(count(page)).toHaveText(ed.workspace.toReview(ALL, ALL));
  // What the variants read is asked for when the tab is first opened, and not again.
  expect(asked).toBe(0);
  await tab(page, t.title).click();
  await listed(page, ALL);
  await tab(page, ed.workspace.witnesses).click();
  await tab(page, t.title).click();
  await listed(page, ALL);
  expect(asked).toBe(1);

  // In the order of the text, the edition's reading first; only those in view are drawn.
  await expect(rows(page).first()).toHaveText(/^\s*1\s*Edition:\s*ἐς V\s*εἰς R G\s*$/u);
  expect(await rows(page).count()).toBeLessThan(ALL);
  await expect(entry(page, '2 μύρα')).toContainText('μύρα, R');
  await expect(entry(page, '7 7 8')).toContainText('8 7 R');
  await shoot(page, 'tab');

  // Letters are found whatever their accents, breathings and capitals.
  await search(page).fill('ΕΙΣ');
  await listed(page, 10);
  await expect(rows(page).last()).toHaveAttribute('aria-rowindex', '10');
  await all(page).check();
  await expect(pane(page).getByText(t.ticked(10))).toBeVisible();
  await button(page, ed.minor).click();
  await expect(message(page)).toHaveText(t.markedMinor(10));
  await listed(page, 0);
  await expect(count(page)).toHaveText(ed.workspace.toReview(ALL - 10, ALL - 10));
  await expect(page.locator('.cm-content .vs-site').getByText('ἐς', { exact: true })).toHaveCount(
    0,
  );
  await search(page).fill('');
  await listed(page, ALL - 10);
  await choose(page, t.show, t.minor);
  await listed(page, 10);
  await shoot(page, 'minor');

  // Where all those ticked are minor, the button takes the mark back, as in the band.
  await box(page, '1 ἐς').check();
  await box(page, '5 ἐς').check();
  await expect(all(page)).toBeChecked({ indeterminate: true });
  await expect(button(page, ed.minor)).toHaveAttribute('aria-pressed', 'true');
  await button(page, ed.minor).click();
  await expect(message(page)).toHaveText(t.notMinor(2));
  await listed(page, 8);
  // Undo takes back that act alone.
  await button(page, t.undo).click();
  await expect(message(page)).toHaveText(t.undone(2));
  await listed(page, 10);
  await expect(button(page, t.undo)).toHaveCount(0);

  // The kinds: the text kept at every interpretative variant.
  await choose(page, t.show, t.toReview);
  await choose(page, t.kind, ed.interpretative);
  await listed(page, 10);
  await all(page).check();
  await button(page, ed.keep).click();
  await expect(message(page)).toHaveText(t.kept(10));
  await listed(page, 0);
  await expect(count(page)).toHaveText(ed.workspace.toReview(ALL - 20, ALL - 10));
  await choose(page, t.show, t.all);
  await expect(entry(page, '2 μύρα')).toContainText(t.reviewed);

  // A witness: where it departs from the text.
  await choose(page, t.kind, t.everyKind);
  await choose(page, t.witness, 'G');
  await listed(page, 30);
  await choose(page, t.witness, 'V');
  await listed(page, 0);
  // With nothing found everything is there as before, and the buttons say that nothing is ticked.
  await button(page, ed.keep).click();
  await expect(message(page)).toHaveText(t.noneTicked);
  await shoot(page, 'nothing-found');

  // What is no longer listed is not ticked.
  await choose(page, t.witness, t.anyWitness);
  await listed(page, ALL);
  await box(page, '1 ἐς').check();
  await box(page, '1 ξυνουσίαν').check();
  await search(page).fill('ξυν');
  await expect(pane(page).getByText(t.ticked(1))).toBeVisible();
  await search(page).fill('');
  await expect(pane(page).getByText(t.ticked(1))).toBeVisible();

  // All of it is stored.
  await page.reload();
  await expect(count(page)).toHaveText(ed.workspace.toReview(ALL - 20, ALL - 10));
});

test('an entry goes to its variant, and the list follows what is done elsewhere', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('step');
  await openEditor(page, edition);
  await tab(page, t.title).click();
  await listed(page, ALL);

  await entry(page, '3 τρόπον').getByRole('button').click();
  await expect(active(page)).toContainText('τόπον');
  await expect(entry(page, '3 τρόπον')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.cm-content .vs-active')).toHaveText('τρόπον');
  // The order of verses: its lines are lit.
  await entry(page, '7 7 8').getByRole('button').click();
  await expect(page.locator('.apparatus-band [data-order][data-active]')).toBeVisible();
  await expect(page.locator('.cm-content .vs-active').first()).toHaveText('τίνα');
  // An entry far down, whose verse the editor has not been given yet.
  await grid(page).evaluate((node) => (node.scrollTop = node.scrollHeight));
  await entry(page, '39 τρόπον').getByRole('button').click();
  await expect(active(page)).toContainText('τόπον');
  await expect(page.locator('.cm-content .vs-active')).toHaveText('τρόπον');

  // A step brings the entry of the variant into view.
  await page.keyboard.press('Alt+n');
  await expect(entry(page, '1 ἐς')).toHaveAttribute('aria-current', 'true');
  await expect(entry(page, '1 ἐς')).toBeInViewport();
  // What is judged in the band leaves the list, or comes to it.
  await page.keyboard.press('Alt+m');
  await listed(page, ALL - 1);
  await page.keyboard.press('Alt+m');
  await listed(page, ALL);
  await page.keyboard.press('Alt+k');
  await listed(page, ALL - 1);

  // A reading adopted, and a word typed, are in the list once they are compared.
  await choose(page, t.show, t.all);
  await page.keyboard.press('Alt+ArrowDown');
  await expect(entry(page, '1 ξυνουσίαν')).toHaveAttribute('aria-current', 'true');
  await active(page).locator('.rows .take').first().click();
  await expect(entry(page, '1 συνουσίαν')).toContainText('ξυνουσίαν V');
  await expect(entry(page, '1 συνουσίαν')).toContainText(t.reviewed);
  await page.keyboard.press('Control+z');
  await expect(entry(page, '1 ξυνουσίαν')).toContainText('συνουσίαν R G');
  await page
    .locator('.cm-content .cm-token')
    .getByText('ἦλθον', { exact: true })
    .first()
    .dblclick();
  await page.keyboard.type('ἥκω');
  await expect(entry(page, '1 ἥκω')).toContainText('ἦλθον V R G', { timeout: 15_000 });
  await expect(pane(page).getByText(t.listed(ALL + 1), { exact: true })).toBeVisible();
  // The kind is set in the band, and the list knows it.
  await choose(page, t.kind, ed.interpretative);
  await listed(page, 10);
  await entry(page, '2 μύρα').getByRole('button').click();
  await active(page)
    .getByRole('button', { name: /^Interpretative:/u })
    .click();
  await listed(page, 9);
});

test('Undo leaves alone what another has judged since, and says so', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('undo');
  await openEditor(page, edition);
  await tab(page, t.title).click();
  await search(page).fill('ξυνουσια');
  await listed(page, 10);
  await all(page).check();
  await button(page, ed.minor).click();
  await expect(message(page)).toHaveText(t.markedMinor(10));
  // Another editor says of one of them that it is minor, for a reason of his own.
  const [row] = await db
    .select()
    .from(editionSiteKinds)
    .where(
      and(
        eq(editionSiteKinds.editionId, edition.id),
        eq(editionSiteKinds.segmentId, segmentOf.get('5')!),
      ),
    );
  await db
    .update(editionSiteKinds)
    .set({ setBy: helperId, setAt: new Date() })
    .where(
      and(eq(editionSiteKinds.editionId, edition.id), eq(editionSiteKinds.siteKey, row!.siteKey)),
    );
  await button(page, t.undo).click();
  await expect(message(page)).toHaveText(`${t.undone(9)}; ${t.left(1)}`);
  await listed(page, 9);
  await choose(page, t.show, t.minor);
  await listed(page, 1);
  await expect(box(page, '5 ξυνουσίαν')).toBeVisible();
  const left = await db
    .select()
    .from(editionSiteKinds)
    .where(eq(editionSiteKinds.editionId, edition.id));
  expect(left.map((x) => [x.siteKey, x.minor, x.setBy])).toEqual([[row!.siteKey, true, helperId]]);

  // Ctrl+Z is the text's: a judgement is not among what it takes back.
  await choose(page, t.show, t.toReview);
  await all(page).check();
  await button(page, ed.keep).click();
  await expect(message(page)).toHaveText(t.kept(9));
  await page.keyboard.press('Control+z');
  await expect(message(page)).toHaveText(t.kept(9));
  await listed(page, 0);
});

test('the keyboard goes through the list, ticks, and keeps its place', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  const edition = await makeEdition('keys');
  await openEditor(page, edition);
  await tab(page, t.title).click();
  await listed(page, ALL);
  await shoot(page, 'tab-1024');

  // One stop of Tab for the whole list, after the buttons.
  await button(page, ed.minor).focus();
  await page.keyboard.press('Tab');
  await expect(box(page, '1 ἐς')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(box(page, '1 ἐς')).toBeChecked();
  await page.keyboard.press('ArrowDown');
  await expect(box(page, '1 ξυνουσίαν')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(pane(page).getByText(t.ticked(2))).toBeVisible();
  // Enter goes to the variant, from the box as from the words, and the focus stays.
  await page.keyboard.press('Enter');
  await expect(active(page)).toContainText('μύρα');
  await expect(box(page, '2 μύρα')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(entry(page, '3 τρόπον').getByRole('button')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(active(page)).toContainText('τόπον');
  // To the ends of the list, though they are not drawn before one comes there.
  await page.keyboard.press('End');
  await expect(entry(page, '39 τρόπον').getByRole('button')).toBeFocused();
  await expect(entry(page, '39 τρόπον')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('PageUp');
  await page.keyboard.press('PageUp');
  await expect(entry(page, '39 τρόπον')).not.toBeInViewport();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await expect(box(page, '1 ἐς')).toBeFocused();
  await expect(entry(page, '1 ἐς')).toBeInViewport({ ratio: 1 });

  // The keys of the band work from a box; the entry that goes gives the focus to the one in its place.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Alt+k');
  await listed(page, ALL - 1);
  await expect(box(page, '1 ξυνουσίαν')).toBeFocused();
  // One of the two ticked has gone with it.
  await expect(pane(page).getByText(t.ticked(1))).toBeVisible();

  // After an act the focus stays on the button, after an undo it is in the list again.
  await button(page, ed.minor).focus();
  await page.keyboard.press('Enter');
  await expect(message(page)).toHaveText(t.markedMinor(1));
  await expect(button(page, ed.minor)).toBeFocused();
  await button(page, t.undo).focus();
  await page.keyboard.press('Enter');
  await expect(message(page)).toHaveText(t.undone(1));
  await expect(grid(page).locator(':focus')).toHaveCount(1);
  await shoot(page, 'keys-1024');

  // The width of the pane is kept, and the list with it, down to the narrowest.
  const splitter = page.getByRole('separator', { name: ed.workspace.resizeSide });
  await splitter.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Home');
  const width = async () => Math.round((await pane(page).boundingBox())!.width);
  const narrow = await width();
  await page.reload();
  await expect(count(page)).toHaveText(ed.workspace.toReview(ALL - 1, ALL));
  await tab(page, t.title).click();
  await listed(page, ALL - 1);
  await expect.poll(width).toBe(narrow);
  await shoot(page, 'narrowest-1024');
});

test('the tab is the same where there is no variant', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const edition = await makeEdition('empty', 0);
  await openEditor(page, edition);
  await tab(page, t.title).click();
  await listed(page, 0);
  await expect(search(page)).toBeEnabled();
  for (const which of [t.show, t.kind, t.witness])
    await expect(pane(page).getByLabel(which, { exact: true })).toBeEnabled();
  await expect(all(page)).toBeEnabled();
  await expect(button(page, ed.keep)).toBeEnabled();
  await expect(button(page, ed.minor)).toBeEnabled();
  await shoot(page, 'no-variants');
});
