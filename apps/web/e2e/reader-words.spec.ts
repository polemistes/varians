/**
 * What the reader and the edition editor show at a word: its frame in the
 * facsimile, the editor's note on it, the signs around it, the name of who
 * speaks it, and the number that adopts a reading of it.
 *
 * The edition has eight verses of a play as V has them. R has other words in
 * some, and stands on two pages whose images are drawn here, 1r on light
 * parchment and 1v on dark, with a box around every word.
 *
 * The words of a variant are framed in the facsimile, with nothing laid over
 * them, and are all in view with some of the line around them, in a panel of
 * any width and height; in the editor's pane too, where the image keeps its
 * size. Words with a note are marked as those of a variant are, and open the
 * note, which begins with its words. Greek names in small capitals have no
 * accents, and are the names as written for whoever copies or hears them.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import {
  SCHEME_PRESETS,
  fromText,
  isToken,
  newId,
  type Item,
  type Stream,
  type Token,
} from '@varians/core';
import {
  createDatabase,
  editionSigla,
  editions,
  notes,
  pages as pagesTable,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
  zones,
  type Database,
} from '@varians/db';
import { asc, eq, inArray } from 'drizzle-orm';
import { editor as ed } from '../src/lib/strings/editor';
import { reader as rd } from '../src/lib/strings/reader';
import { s } from '../src/lib/strings/en';
import { replaceContent } from '../src/lib/server/documents/service.ts';
import { DEFAULT_CONVENTIONS } from '../src/lib/server/seed/sample.ts';
import { resolveLabels, schemeOfWork } from '../src/lib/server/segments.ts';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `words-${stamp}@example.org`;
const password = 'a long enough password';
const WORK = `words-work-${stamp}`;
const EDITION = `words-edition-${stamp}`;
const SLUGS = ['r', 'v'].map((x) => `words-${x}-${stamp}`);
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots/reader-words';

const LINES = [
  'οὐχ οὗτος ὁ τρόπος ταχὺ γὰρ ἂν ξυνήλθομεν',
  'ἀλλʼ ἔστιν ὑπʼ ἐμοῦ πρᾶγμʼ ἀνεζητημένον',
  'πολλαῖσί τʼ ἀγρυπνίαισιν ἐρριπτασμένον',
  'ἦ πού τι λεπτόν ἐστι τοὐρριπτασμένον',
  'οὕτω γε λεπτὸν ὥσθʼ ὅλης τῆς Ἑλλάδος',
  'ἐν ταῖς γυναιξίν ἐστιν ἡ σωτηρία',
  'ἐν ταῖς γυναιξίν ἐπʼ ὀλίγου γʼ εἴχετο',
  'ὡς ἔστʼ ἐν ἡμῖν τῆς πόλεως τὰ πράγματα',
];
const LABELS = LINES.map((_, k) => String(25 + k));
const SPEAKERS: Record<number, string> = { 0: 'Λυσιστράτη', 3: 'Καλονίκη', 4: 'Λυσιστράτη' };
/** A verse as R has it: at the end of its line, at the beginning of one, and in the middle. */
const inR = (line: string) =>
  line
    .replace('ἀνεζητημένον', 'ἂν ἐζητημένον')
    .replace('οὕτω γε', 'ὣς δὲ')
    .replace('ὀλίγου γʼ', 'ὀλίγων γὰρ');

// The images: a line of the page is 24 pixels high, a letter 12 wide.
const PAGE = { width: 900, height: 1200 };
const LINE = 24;

/** A page with some verses written on it, and the box of each word as fractions of the image. */
async function drawn(verses: string[], ground: string, ink: string) {
  const boxes: { x: number; y: number; w: number; h: number }[][] = [];
  const text: string[] = [];
  verses.forEach((verse, n) => {
    const y = 300 + n * 40;
    let x = 60;
    boxes.push(
      verse.split(' ').map((word) => {
        const w = Array.from(word).length * 12;
        text.push(
          `<text x="${x}" y="${y + 18}" font-size="20" font-family="Noto Serif, serif" fill="${ink}" textLength="${w}" lengthAdjust="spacingAndGlyphs">${word}</text>`,
        );
        const box = {
          x: x / PAGE.width,
          y: y / PAGE.height,
          w: w / PAGE.width,
          h: LINE / PAGE.height,
        };
        x += w + 10;
        return box;
      }),
    );
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE.width}" height="${PAGE.height}"><rect width="100%" height="100%" fill="${ground}"/>${text.join('')}</svg>`;
  return { buffer: await sharp(Buffer.from(svg)).png().toBuffer(), boxes };
}

let db: Database;
let pool: ReturnType<typeof createDatabase>['pool'];

async function build(page: Page, userId: string) {
  const schemeId = newId();
  await db.insert(referenceSchemes).values({
    id: schemeId,
    name: `Verses ${stamp}`,
    levels: SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!.scheme.levels,
    createdBy: userId,
  });
  const workId = newId();
  await db
    .insert(works)
    .values({ id: workId, slug: WORK, title: `Lysistrata ${stamp}`, schemeId, createdBy: userId });
  const segments = await resolveLabels(db, await schemeOfWork(db, workId), LABELS);
  const segmentOf = (n: number) => ({ segmentId: segments.get(LABELS[n]!)!.id });

  const editionId = newId();
  await db.insert(editions).values({
    id: editionId,
    workId,
    slug: EDITION,
    title: 'Lysistrata, words',
    editors: ['Editor'],
    ownerId: userId,
    conventions: DEFAULT_CONVENTIONS,
  });
  for (const [position, siglum] of ['R', 'V'].entries()) {
    const witnessId = newId();
    await db.insert(witnesses).values({
      id: witnessId,
      slug: SLUGS[position]!,
      siglum,
      name: siglum === 'R' ? 'Ravennas 429 (Biblioteca Classense)' : 'Palatinus Gr. 67',
      createdBy: userId,
    });
    const boxes: { x: number; y: number; w: number; h: number }[][] = [];
    let pageIds: string[] = [];
    if (siglum === 'R') {
      for (const [label, ground, ink, from] of [
        ['1r', '#dccb9f', '#3b2b17', 0],
        ['1v', '#4a3a27', '#120c06', 4],
      ] as const) {
        const page_ = await drawn(LINES.slice(from, from + 4).map(inR), ground, ink);
        boxes.push(...page_.boxes);
        const response = await page.request.post(`/witnesses/${SLUGS[0]!}/pages?/upload`, {
          headers: { origin: 'http://localhost:4173' },
          multipart: {
            file: { name: `${label}.png`, mimeType: 'image/png', buffer: page_.buffer },
            label,
          },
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
    }
    const items: Item[] = [];
    const mapped: (typeof zones.$inferInsert)[] = [];
    const id = newId();
    LINES.forEach((line, n) => {
      if (n % 4 === 0 && pageIds.length)
        items.push({ kind: 'break', id: newId(), type: 'page', pageId: pageIds[n / 4]! });
      else if (n > 0) items.push({ kind: 'break', id: newId(), type: 'line' });
      const words = fromText(siglum === 'R' ? inR(line) : line, { lang: 'grc' }).items as Token[];
      words[0]!.segment = segmentOf(n);
      items.push(...words);
      words.forEach((word, k) => {
        if (boxes[n])
          mapped.push({
            id: newId(),
            transcriptionId: id,
            pageId: pageIds[Math.floor(n / 4)]!,
            tokenIds: [word.id],
            geometry: { rect: boxes[n]![k]! },
          });
      });
    });
    await db
      .insert(transcriptions)
      .values({ id, witnessId, name: 'Lysistrata', ownerId: userId, keepsWrittenForm: false });
    await replaceContent(db, 'transcription', id, userId, 0, { items }, 'seed');
    if (mapped.length) await db.insert(zones).values(mapped);
    await db
      .insert(editionSigla)
      .values({ editionId, witnessId, transcriptionId: id, siglum, position });
  }

  const stream: Stream = { items: [] };
  LINES.forEach((line, n) => {
    if (n > 0) stream.items.push({ kind: 'break', id: newId(), type: 'line' });
    const words = fromText(line, { lang: 'grc' }).items as Token[];
    const name = SPEAKERS[n];
    if (name)
      stream.items.push({
        kind: 'object',
        id: newId(),
        type: 'paratext',
        text: name,
        attrs: { type: 'speaker' },
        segment: segmentOf(n),
      });
    else words[0]!.segment = segmentOf(n);
    stream.items.push(...words);
  });
  await replaceContent(db, 'edition', editionId, userId, 0, stream, 'start');
  const idsOf = (n: number, ...forms: string[]) => {
    const at = stream.items.filter(isToken);
    const line = LINES.slice(0, n).join(' ').split(' ').length;
    const words = at.slice(line, line + LINES[n]!.split(' ').length);
    return forms.map((form) => words.find((word) => word.form === form)!.id);
  };
  await db.insert(notes).values([
    // On two words without a variant, and on two of which one is a variant's.
    {
      id: newId(),
      editionId,
      ...segmentOf(2),
      tokenIds: idsOf(2, 'ἀγρυπνίαισιν', 'ἐρριπτασμένον'),
      text: 'Said of a sleeper who turns in bed.',
      authorId: userId,
    },
    {
      id: newId(),
      editionId,
      ...segmentOf(6),
      tokenIds: idsOf(6, 'γυναιξίν', 'ἐπʼ', 'ὀλίγου'),
      text: 'The dative is the normal case.',
      authorId: userId,
    },
  ]);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  ({ db, pool } = createDatabase(DATABASE_URL));
  const page = await browser.newPage();
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Words Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  await build(page, user!.id);
  await page.close();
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

/** A picture in the light theme and in the dark. */
async function shoot(page: Page, name: string) {
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/${name}-${theme}.png` });
  }
  await page.evaluate(() => delete document.documentElement.dataset.theme);
}

const word = (page: Page, form: string): Locator =>
  page.locator('.reader .w').getByText(form, { exact: true }).first();

/** The frames in a viewer, as they stand in it once the image has come to rest: how far each is from its edges. */
async function framesIn(viewer: Locator) {
  const read = () =>
    viewer.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return [...node.querySelectorAll('.lit-frames .line')].map((frame) => {
        const at = frame.getBoundingClientRect();
        return {
          left: Math.round(at.left - box.left),
          right: Math.round(box.right - at.right),
          top: Math.round(at.top - box.top),
          bottom: Math.round(box.bottom - at.bottom),
          height: Math.round(at.height),
        };
      });
    });
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await read());
        const still = now === last && now !== '[]';
        last = now;
        return still;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return read();
}

const panelOf = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('the words of a variant are framed in the facsimile and all in view, in a panel of any shape', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1300, height: 900 });
  await openReader(page);
  await page.getByRole('button', { name: rd.toolbar.facsimile, exact: true }).click();
  const panel = panelOf(page, rd.panels.facsimile);
  const viewer = panel.locator('.facsimile');
  await expect(viewer.locator('canvas').first()).toBeVisible();
  // The list of witnesses has the room of the row: the shelfmark is not cut off.
  const list = panel.getByRole('combobox');
  const room = await list.evaluate((select: HTMLSelectElement) => {
    // The fonts are not the same on every machine: what is asked is whether the words fit.
    const style = getComputedStyle(select);
    const pen = document.createElement('canvas').getContext('2d')!;
    pen.font = style.font;
    const inner =
      select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return inner - pen.measureText('R  Ravennas 429').width;
  });
  expect(room).toBeGreaterThan(0);

  const seen = async (count: number) => {
    const frames = await framesIn(viewer);
    expect(frames).toHaveLength(count);
    for (const frame of frames)
      for (const side of ['left', 'right', 'top', 'bottom'] as const)
        expect(frame[side], `${side} of ${JSON.stringify(frames)}`).toBeGreaterThan(6);
    // The scan is not blown up: a line of 24 pixels, with the space the frame leaves around it.
    for (const frame of frames) expect(frame.height).toBeLessThanOrEqual(24 * 1.5 + 14);
  };
  // Two words of R for one of the edition's, at the end of a line: one frame, with nothing laid over the words.
  await word(page, 'ἀνεζητημένον').click();
  await seen(1);
  await expect(viewer.locator('.lit-frames .line')).toHaveCSS('fill', 'none');
  await page.keyboard.press('Escape');
  await shoot(page, 'facsimile-light-page');
  // On the dark page: at the beginning of a line, and in the middle of one.
  await word(page, 'οὕτω').click();
  await expect(panel.getByText(rd.panels.page('1v'))).toBeVisible();
  await seen(1);
  await page.keyboard.press('Escape');
  await word(page, 'ὀλίγου').click();
  await seen(1);
  await page.keyboard.press('Escape');
  await shoot(page, 'facsimile-dark-page');

  // The panel shares its height with two others, and is made narrow: the words stay in view.
  await page.getByRole('button', { name: rd.toolbar.variants, exact: true }).click();
  await page.getByRole('button', { name: rd.toolbar.witnesses, exact: true }).click();
  await seen(1);
  await word(page, 'ἀνεζητημένον').click();
  await seen(1);
  await page.keyboard.press('Escape');
  const splitter = page.getByRole('separator', { name: rd.panels.resize });
  await splitter.focus();
  await page.keyboard.press('Home');
  await seen(1);
  await page.keyboard.press('End');
  await seen(1);
  await page.keyboard.press('Home');
  await shoot(page, 'facsimile-low-and-narrow');
  // Once the reader has brought the image nearer, it is not taken back to where it was.
  await viewer.getByRole('button', { name: rd.panels.viewer.zoomIn }).click();
  const near = (await framesIn(viewer))[0]!;
  await page.getByRole('button', { name: rd.toolbar.witnesses, exact: true }).click();
  expect((await framesIn(viewer))[0]!.height).toBeGreaterThanOrEqual(near.height);
});

test('a word with a note is marked as one with a variant is, and opens the note, which begins with its words', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await openReader(page);
  const dialog = (name: string) => page.getByRole('dialog', { name });
  for (const form of ['ἀγρυπνίαισιν', 'ἐρριπτασμένον']) {
    await expect(word(page, form)).toHaveClass(/dotted/u);
    await expect(word(page, form)).toHaveRole('button');
  }
  await expect(word(page, 'πολλαῖσί')).not.toHaveClass(/dotted/u);
  await word(page, 'ἐρριπτασμένον').click();
  const note = dialog(rd.entry.noteTitle('27'));
  await expect(note).toContainText(
    'ἀγρυπνίαισιν ἐρριπτασμένον: Said of a sleeper who turns in bed.',
  );
  // All its words are lit with it.
  await expect(page.locator('.reader .w[data-active]')).toHaveText([
    'ἀγρυπνίαισιν',
    'ἐρριπτασμένον',
  ]);
  await shoot(page, 'note');
  await page.keyboard.press('Escape');
  // From the keyboard, at the first of its words, which has the focus again when it closes.
  await word(page, 'ἀγρυπνίαισιν').focus();
  await page.keyboard.press('Enter');
  await expect(note).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(word(page, 'ἀγρυπνίαισιν')).toBeFocused();

  // A note that reaches over a word of a variant stands in the variant's window there, once.
  await word(page, 'ὀλίγου').click();
  const variant = dialog(rd.entry.title('31'));
  await expect(variant).toContainText('ὀλίγων γὰρ');
  await expect(variant.getByText('γυναιξίν ἐπʼ ὀλίγου:')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await word(page, 'ἐπʼ').click();
  await expect(dialog(rd.entry.noteTitle('31'))).toContainText('γυναιξίν ἐπʼ ὀλίγου: The dative');
  await page.keyboard.press('Escape');
  // The list of variants says on which words a note is.
  await page.getByRole('button', { name: rd.toolbar.variants, exact: true }).click();
  await expect(panelOf(page, rd.panels.variants)).toContainText(
    'ἀγρυπνίαισιν ἐρριπτασμένον: Said of a sleeper',
  );
  await shoot(page, 'note-in-the-list');
});

test('a Greek name in small capitals has no accents, and is copied and read aloud as it is written', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await openReader(page);
  const names = page.locator('.reader .speaker-margin');
  const shown = names.locator('.name');
  await expect(shown).toHaveCount(3);
  expect(await shown.evaluateAll((all) => all.map((x) => getComputedStyle(x, '::before').content)))
    // What is shown, and that it is not read aloud a second time.
    .toEqual(['Λυσιστρατη', 'Καλονικη', 'Λυσιστρατη'].map((name) => `"${name}" / ""`));
  await expect(names.nth(1)).toHaveText('Καλονίκη');
  await expect(page.locator('.reader [data-line="3"]')).toMatchAriaSnapshot(`- text: /Καλονίκη/`);
  const copied = await page.locator('.reader [data-line="3"]').evaluate((line) => {
    getSelection()!.selectAllChildren(line);
    return getSelection()!.toString();
  });
  expect(copied).toContain('Καλονίκη');
  expect(copied).not.toContain('Καλονικη');
  await shoot(page, 'names-selected');
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await shoot(page, 'names');
});

test('in the editor the words are framed in view at the size the image has, each reading has its number, and the signs are the edition’s', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1300, height: 900 });
  await signIn(page);
  await page.goto(`/editions/${EDITION}/edit`);
  await page.waitForLoadState('networkidle');
  const text = page.locator('.cm-content');
  const token = (form: string) =>
    text.locator('.cm-token').getByText(form, { exact: true }).first();
  const band = page.locator('.apparatus-band');
  const active = band.locator('[data-active]');

  await page.getByRole('tab', { name: ed.witness.image }).click();
  await token('ἀνεζητημένον').click();
  const viewer = page.locator('.witness-pane .facsimile');
  await expect(viewer.locator('.lit-frames .line')).toHaveCount(1);
  for (let k = 0; k < 3; k++) await viewer.getByRole('button', { name: 'Zoom In' }).click();
  const size = (await framesIn(viewer))[0]!.height;
  // The next variant is on the other page, and the one after it lower down: in view, and as large as before.
  for (const form of ['οὕτω', 'ὀλίγου']) {
    await token(form).click();
    await expect(active).toContainText(form);
    const [frame] = await framesIn(viewer);
    expect(Math.abs(frame!.height - size)).toBeLessThanOrEqual(1);
    expect(frame!.left).toBeGreaterThan(0);
    expect(frame!.top).toBeGreaterThan(0);
    expect(frame!.bottom).toBeGreaterThan(0);
  }
  await shoot(page, 'editor-image');

  // The reading that Alt+1 adopts has its number before it, and no other variant has numbers.
  await expect(band.locator('.number')).toHaveText(['1']);
  await expect(active.locator('.row', { hasText: 'ὀλίγων γὰρ' }).locator('.number')).toHaveText(
    '1',
  );
  await page.keyboard.press('Alt+1');
  await expect(token('ὀλίγων')).toBeVisible();

  // Supplied, deleted, a crux on two words: the same signs in the text, the band, the list and the reader.
  const marks = page.getByRole('toolbar', { name: ed.dialogs.insert.marks });
  const sign = (form: string, side: '::before' | '::after') =>
    token(form)
      .locator(
        'xpath=descendant-or-self::*[contains(@class, "cm-mark")] | ancestor::*[contains(@class, "cm-mark")]',
      )
      .first()
      .evaluate((node, at) => getComputedStyle(node, at).content, side);
  await token('ἀνεζητημένον').dblclick();
  await marks.getByRole('button', { name: ed.workspace.supplied }).click();
  await token('γε').dblclick();
  await marks.getByRole('button', { name: ed.workspace.deleted }).click();
  await token('τῆς').first().dblclick();
  await page.keyboard.press('Control+Shift+ArrowRight');
  await marks.getByRole('button', { name: ed.workspace.crux }).click();
  expect([await sign('ἀνεζητημένον', '::before'), await sign('ἀνεζητημένον', '::after')]).toEqual([
    '"⟨"',
    '"⟩"',
  ]);
  expect([await sign('γε', '::before'), await sign('γε', '::after')]).toEqual(['"["', '"]"']);
  expect([await sign('τῆς', '::before'), await sign('Ἑλλάδος', '::after')]).toEqual(['"†"', '"†"']);
  await expect(page.locator('[aria-live=polite]').first()).toHaveText('Saved', { timeout: 15_000 });
  await token('ἀνεζητημένον').click();
  await expect(active).toContainText('⟨ἀνεζητημένον⟩');
  await page.getByRole('tab', { name: ed.variants.title }).click();
  const list = page.getByRole('region', { name: ed.variants.title });
  await expect(list).toContainText('⟨ἀνεζητημένον⟩');
  await expect(list).toContainText('οὕτω [γε]');
  await shoot(page, 'editor-signs');
  await page.goto(`/editions/${EDITION}?draft=1`);
  const line = (n: number) => page.locator(`.reader [data-line="${n}"] .words`);
  await expect(line(1)).toContainText('⟨ἀνεζητημένον⟩');
  await expect(line(4)).toContainText('οὕτω [γε] λεπτὸν');
  await expect(line(4)).toContainText('†τῆς Ἑλλάδος†');
});
