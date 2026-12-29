/**
 * A verse divided between speakers in the reader. It stands on steps: a row
 * for each part, the speaker where the speakers stand, the words set in to
 * where those before them ended, or by a fixed step where the page has not
 * the room; and it is one line all the same, with one number, copied and read
 * aloud in order. Among the words the speakers leave it one row, and a
 * paragraph of prose has no steps. The edition is made here, with one
 * witness, V, that differs in a word of the second step of 1.23.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SCHEME_PRESETS, fromText, newId, type Item, type Stream, type Token } from '@varians/core';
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
import { eq } from 'drizzle-orm';
import { reader as rd } from '../src/lib/strings/reader';
import { s } from '../src/lib/strings/en';
import { replaceContent } from '../src/lib/server/documents/service.ts';
import { publishTranscription } from '../src/lib/server/publish.ts';
import { DEFAULT_CONVENTIONS } from '../src/lib/server/seed/sample.ts';
import { resolveLabels, schemeOfWork } from '../src/lib/server/segments.ts';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `steps-${stamp}@example.org`;
const password = 'a long enough password';
const WORK = `steps-work-${stamp}`;
const EDITION = `steps-edition-${stamp}`;
const SLUG = `steps-v-${stamp}`;
// Where the screenshots are written: Playwright's own folder of results, which is not tracked.
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots/reader-steps';

const ΛΥ = 'Λυσιστράτη';
const ΚΑ = 'Καλονίκη';
/** The lines, each a segment, as what each speaks: a name, or null where the speaker of the line before goes on. */
const LINES: [string | null, string][][] = [
  [[ΚΑ, 'ἐφʼ ὅ τι ποθʼ ἡμᾶς τὰς γυναῖκας συγκαλεῖς;']],
  [
    [null, 'τί τὸ πρᾶγμα; πηλίκον τι;'],
    [ΛΥ, 'μέγα.'],
    [ΚΑ, 'μῶν καὶ παχύ;'],
  ],
  [
    [ΛΥ, 'καὶ νὴ Δία παχύ.'],
    [ΚΑ, 'κᾆτα πῶς οὐχ ἥκομεν;'],
  ],
  [[ΛΥ, 'οὐχ οὗτος ὁ τρόπος· ταχὺ γὰρ ἂν ξυνήλθομεν.']],
  [[null, 'ἀλλʼ ἔστιν ὑπʼ ἐμοῦ πρᾶγμʼ ἀνεζητημένον']],
  // A paragraph of prose.
  [
    [ΚΑ, 'ἦ πού τι λεπτόν ἐστι τοὐρριπτασμένον;'],
    [ΛΥ, 'οὕτω γε λεπτὸν ὥσθʼ ὅλης τῆς Ἑλλάδος ἐν ταῖς γυναιξίν ἐστιν ἡ σωτηρία.'],
  ],
];
const LABELS = LINES.map((_, k) => `1.${k + 22}`);
const DIVIDED = 1;

let db: Database;
let pool: ReturnType<typeof createDatabase>['pool'];
let editionId = '';

async function build(userId: string) {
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
    title: 'A divided verse',
    schemeId,
    createdBy: userId,
  });
  const segments = await resolveLabels(db, await schemeOfWork(db, workId), LABELS);

  /** The text, with the names of the speakers or without them. */
  const textOf = (named: boolean): Stream => {
    const items: Item[] = [];
    LINES.forEach((parts, n) => {
      const prose = n === LINES.length - 1;
      if (prose) items.push({ kind: 'break', id: newId(), type: 'paragraph', lineation: 'prose' });
      else if (n > 0) items.push({ kind: 'break', id: newId(), type: 'line' });
      const line: Item[] = parts.flatMap(([speaker, text]): Item[] => [
        ...(speaker && named
          ? [
              {
                kind: 'object' as const,
                id: newId(),
                type: 'paratext' as const,
                text: speaker,
                attrs: { type: 'speaker' },
              },
            ]
          : []),
        ...fromText(text, { lang: 'grc' }).items,
      ]);
      const first = line[0] as Token;
      first.segment = { segmentId: segments.get(LABELS[n]!)!.id };
      items.push(...line);
    });
    return { items };
  };

  const witnessId = newId();
  await db.insert(witnesses).values({
    id: witnessId,
    slug: SLUG,
    siglum: 'V',
    name: 'Codex V',
    createdBy: userId,
  });
  const transcriptionId = newId();
  await db.insert(transcriptions).values({
    id: transcriptionId,
    witnessId,
    name: 'The verses',
    ownerId: userId,
    keepsWrittenForm: false,
  });
  const inV = textOf(false);
  for (const item of inV.items)
    if (item.kind === 'token' && item.form === 'μέγα.') item.form = 'μέγιστον.';
  await replaceContent(db, 'transcription', transcriptionId, userId, 0, inV, 'seed');
  await publishTranscription(db, transcriptionId, userId);

  editionId = newId();
  await db.insert(editions).values({
    id: editionId,
    workId,
    slug: EDITION,
    title: 'A verse on steps',
    editors: ['Editor'],
    ownerId: userId,
    conventions: DEFAULT_CONVENTIONS,
  });
  await replaceContent(db, 'edition', editionId, userId, 0, textOf(true), 'start');
  await db
    .insert(editionSigla)
    .values([{ editionId, witnessId, transcriptionId, siglum: 'V', position: 0 }]);
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  ({ db, pool } = createDatabase(DATABASE_URL));
  const page = await browser.newPage();
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Steps Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  await page.close();
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (!user) throw new Error('registration failed');
  await build(user.id);
  mkdirSync(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  await db.delete(works).where(eq(works.slug, WORK));
  await db.delete(witnesses).where(eq(witnesses.slug, SLUG));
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

/** The draft in the reader, with the speakers where the edition has them. */
async function openReader(page: Page, speakerDisplay: 'inline' | 'margin' | 'own-line') {
  await db
    .update(editions)
    .set({ conventions: { ...DEFAULT_CONVENTIONS, speakerDisplay } })
    .where(eq(editions.id, editionId));
  await page.goto(`/editions/${EDITION}?draft=1`);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('.reader [data-sites][role="button"]').first()).toBeVisible();
}

const line = (page: Page, n: number) => page.locator(`.reader [data-line="${n}"]`);

/** The rows of a line: where the ink of each part's words stands, its first word's and its last's, and its speaker's. */
function rows(page: Page, n: number) {
  return line(page, n).evaluate((element) => {
    const em = parseFloat(getComputedStyle(element).fontSize);
    const ink = (from: Element, to: Element = from) => {
      const range = document.createRange();
      range.setStart(from, 0);
      range.setEnd(to, to.childNodes.length);
      const boxes = [...range.getClientRects()].filter((r) => r.width > 0);
      return {
        left: boxes[0]!.left,
        right: boxes[boxes.length - 1]!.right,
        top: boxes[0]!.top,
        lines: new Set(boxes.map((r) => Math.round(r.top))).size,
      };
    };
    const names = [...element.querySelectorAll('.speaker-margin, .words .speaker')].map((name) => ({
      text: name.textContent,
      // Of the name as written, which stands under what is shown of it.
      ...ink(name.querySelector('.written') ?? name),
    }));
    const parts = [...element.querySelectorAll('.run')].map((run) => {
      const words = [...run.querySelectorAll('[data-token]')];
      return ink(words[0]!, words[words.length - 1]!);
    });
    return { em, names, parts };
  });
}

/** What a selection over a whole line copies. */
const copied = (page: Page, n: number) =>
  line(page, n).evaluate((element) => {
    const selection = window.getSelection()!;
    selection.selectAllChildren(element);
    const text = selection.toString();
    selection.removeAllRanges();
    return text;
  });

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('a verse divided between speakers stands on steps at every size of the text, and on fixed steps in a narrow window', async ({
  page,
}) => {
  await signIn(page);
  await openReader(page, 'margin');
  await expect(page.locator('.reader [data-line]')).toHaveCount(LINES.length);
  // One line, with one number: only the first of its rows has one.
  await expect(line(page, DIVIDED).locator('.label')).toHaveCount(1);

  for (const size of ['small', 'normal', 'large'] as const) {
    await page.setViewportSize({ width: 1300, height: 800 });
    await page.getByRole('button', { name: rd.toolbar.settings }).click();
    const sizes = page.getByRole('group', { name: rd.settings.textSize });
    await sizes.getByText(rd.settings.sizes[size], { exact: true }).click();
    await page.keyboard.press('Escape');

    const wide = await rows(page, DIVIDED);
    expect(wide.names.map((name) => name.text)).toEqual([ΛΥ, ΚΑ]);
    expect(wide.parts).toHaveLength(3);
    for (const k of [1, 2]) {
      const [above, part] = [wide.parts[k - 1]!, wide.parts[k]!];
      // The words begin where those before them ended, a space on, on the next row.
      expect(part.left - above.right).toBeGreaterThan(0);
      expect(part.left - above.right).toBeLessThan(0.5 * wide.em);
      expect(part.top - above.top).toBeCloseTo(1.65 * wide.em, 0);
      // The speaker stands beside them, clear of where every line begins.
      const name = wide.names[k - 1]!;
      expect(Math.abs(name.top - part.top)).toBeLessThan(1.5);
      expect(name.right).toBeLessThan(wide.parts[0]!.left);
    }
    await page.screenshot({ path: `${SHOTS}/margin-1300-${size}.png` });

    // No room for the verse in one line: each part is set in by the same step, and nothing is wider than the page.
    await page.setViewportSize({ width: 390, height: 800 });
    const narrow = await rows(page, DIVIDED);
    const start = narrow.parts[0]!.left;
    expect(narrow.parts[1]!.left - start).toBeCloseTo(1.5 * narrow.em, 0);
    expect(narrow.parts[2]!.left - start).toBeCloseTo(3 * narrow.em, 0);
    for (const k of [1, 2])
      expect(Math.abs(narrow.names[k - 1]!.top - narrow.parts[k]!.top)).toBeLessThan(1.5);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/margin-390-${size}.png` });
  }

  // At every width the parts stand the one way or the other, all together.
  const steps = new Set<string>();
  for (let width = 380; width <= 1000; width += 20) {
    await page.setViewportSize({ width, height: 800 });
    const { em, parts } = await rows(page, DIVIDED);
    const gaps = [1, 2].map((k) => (parts[k]!.left - parts[k - 1]!.right) / em);
    const fixed = [1, 2].map((k) => (parts[k]!.left - parts[0]!.left) / em / k);
    const onSteps = gaps.every((gap) => gap > 0 && gap < 0.5);
    const onFixed = fixed.every((step) => Math.abs(step - 1.5) < 0.1);
    expect(onSteps || onFixed, `at ${width}: ${gaps.join(' ')}, ${fixed.join(' ')}`).toBe(true);
    if (onSteps) expect(parts.every((part) => part.lines === 1)).toBe(true);
    steps.add(onSteps ? 'steps' : 'fixed');
  }
  expect([...steps]).toEqual(['fixed', 'steps']);
});

test('the parts of the verse are copied and read aloud in order, once each, and open their variants', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  await signIn(page);
  await openReader(page, 'margin');
  const text = ['τί τὸ πρᾶγμα; πηλίκον τι;', ΛΥ, 'μέγα.', ΚΑ, 'μῶν καὶ παχύ;'];
  expect((await copied(page, DIVIDED)).split(/\s*\n\s*/u).filter(Boolean)).toEqual(text);
  const aloud = (await line(page, DIVIDED).ariaSnapshot()).replace(/[^\p{L};. ]+/gu, ' ');
  expect(aloud.match(/πηλίκον/gu)).toHaveLength(1);
  expect(aloud.match(/μῶν/gu)).toHaveLength(1);
  expect(aloud.indexOf(ΛΥ)).toBeGreaterThan(aloud.indexOf('πηλίκον'));
  expect(aloud.indexOf(ΚΑ)).toBeGreaterThan(aloud.indexOf('μέγα'));

  await line(page, DIVIDED).locator('.w.variant').filter({ hasText: 'μέγα' }).click();
  await expect(page.getByRole('dialog', { name: rd.entry.title(LABELS[DIVIDED]!) })).toContainText(
    'μέγιστον',
  );
  await page.keyboard.press('Escape');

  // The permalink's line is lit on its words, on every row.
  await page.goto(`/editions/${EDITION}/${LABELS[DIVIDED]}?draft=1`);
  await expect(line(page, DIVIDED).locator('.run[data-focus]')).toHaveCount(3);

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${SHOTS}/margin-dark.png` });
  await page.emulateMedia({ colorScheme: 'light', media: 'print' });
  await page.screenshot({ path: `${SHOTS}/margin-print.png` });
});

test('a speaker on a line of its own has the step under it, and among the words there is no step', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 900 });
  await signIn(page);
  await openReader(page, 'own-line');
  const own = await rows(page, DIVIDED);
  expect(own.parts).toHaveLength(3);
  for (const k of [1, 2]) {
    expect(own.parts[k]!.left).toBeGreaterThan(own.parts[k - 1]!.right);
    // The name stands at the start of the row between the two.
    expect(Math.abs(own.names[k - 1]!.left - own.parts[0]!.left)).toBeLessThan(1.5);
    expect(own.names[k - 1]!.top).toBeGreaterThan(own.parts[k - 1]!.top);
    expect(own.names[k - 1]!.top).toBeLessThan(own.parts[k]!.top);
  }
  await page.screenshot({ path: `${SHOTS}/own-line-1300.png` });
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/own-line-390.png` });

  // In prose the names within the paragraph stand in the run of the text.
  await expect(line(page, LINES.length - 1).locator('.run')).toHaveCount(1);
  await expect(line(page, LINES.length - 1).locator('.run')).toContainText(`${ΛΥ} οὕτω`);

  await openReader(page, 'inline');
  await expect(line(page, DIVIDED).locator('.run')).toHaveCount(1);
  await expect(line(page, DIVIDED).locator('.run')).toHaveText(
    `τί τὸ πρᾶγμα; πηλίκον τι; ${ΛΥ} μέγα. ${ΚΑ} μῶν καὶ παχύ;`,
  );
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.screenshot({ path: `${SHOTS}/inline-1300.png` });
});
