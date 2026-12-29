/**
 * The row of commands over a selection, in the workbench and in the edition
 * editor by one rule: it stands over the selected words and never reaches
 * below them, so that a click meant for the next line, or beside the text to
 * let go of a selection, is never one on a button; what stands first in it
 * opens a list or a window; and a click that comes in the moment it has moved
 * is the text's.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { editor as ed } from '../src/lib/strings/editor';
import { workbench as w } from '../src/lib/strings/workbench';
import { line, openTranscript, Records, saved, selectionRow, shot, word } from './records';

const records = new Records('row', ['1r', '1v']);

test.beforeAll(({ browser }) => records.make(browser));
test.afterAll(() => records.remove());
test.beforeEach(({ page }) => records.enter(page));

const box = async (at: Locator) => (await at.boundingBox())!;

/** Fifty verses, each with words of its own. */
const verses = (n: number): [string, string][] =>
  Array.from({ length: n }, (_, k) => [String(k + 1), `λυ${k + 1} χαῖρʼ ὦ φίλη${k + 1}`]);

/** Scroll until a line stands right at the top of the pane, cut or whole. */
async function scrollTo(page: Page, n: number) {
  await line(page, 0).evaluate((node, index) => {
    const scroller = node.closest('.cm-scroller')!;
    const height = node.getBoundingClientRect().height;
    scroller.scrollTop = 36 + index * height;
  }, n);
  await page.waitForTimeout(100);
}

/** The words of the text that are selected. */
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString().trim() ?? '');

test('in the workbench it never lies over the next line, nor beside the text', async ({ page }) => {
  test.setTimeout(120_000);
  const id = await records.transcript('Row', { '1r': verses(50) });
  await openTranscript(page, id);
  const row = selectionRow(page);
  const scroller = page.locator('.cm-scroller').first();

  // In the first line of the text there is room for it over the words, within the pane.
  await word(page, 'λυ1').dblclick();
  await expect(row).toBeVisible();
  const pane = await box(scroller);
  let at = await box(row);
  expect(at.y).toBeGreaterThanOrEqual(pane.y);
  expect(at.y + at.height).toBeLessThanOrEqual((await box(word(page, 'λυ1'))).y);
  // What opens a list or a window stands first; what takes the words away, last.
  await expect(row.getByRole('button').first()).toHaveText(w.marks.label);
  await expect(row.getByRole('button', { name: w.move.other, exact: true })).toBeVisible();
  await expect(row.getByRole('button').last()).toHaveAccessibleName(w.move.other);
  await shot(page, 'row-first-line');

  // One works downwards in the first lines in sight: each word is double-clicked where it is seen, at once.
  await scrollTo(page, 20);
  for (const form of ['λυ21', 'λυ22', 'λυ23']) {
    const next = await box(word(page, form));
    await page.mouse.dblclick(next.x + 6, next.y + next.height / 2);
    expect(await selected(page)).toBe(form);
    await expect(row).toBeVisible();
    at = await box(row);
    expect(at.y + at.height).toBeLessThanOrEqual(next.y);
    await shot(page, `row-${form}`);
  }

  // A whole page selected: the row stands at the top, and the empty part of the pane lets go of it.
  await page.keyboard.press('Control+a');
  await expect(row).toBeVisible();
  await scroller.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await page.waitForTimeout(100);
  at = await box(row);
  expect(at.y - pane.y).toBeLessThan(12);
  await shot(page, 'row-whole-page');
  const last = await box(word(page, 'φίλη50'));
  await page.mouse.click(last.x + 200, last.y + last.height + 12);
  await expect(row).toHaveCount(0);
  await expect(page.locator('.cm-content .cm-unassigned')).toHaveCount(0);
  await saved(page);
  expect(await records.stored(id)).toHaveLength(50);
});

test('a click in the moment it has come is the text’s', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await records.transcript('Moment', { '1r': verses(8) });
  await openTranscript(page, id);
  const row = selectionRow(page);
  const mark = row.getByRole('button', { name: w.marks.label, exact: true });

  // The pointer rests over the third verse, where the row over a word of the fourth will stand.
  await line(page, 3).click();
  await page.keyboard.press('Home');
  const above = await box(word(page, 'λυ3'));
  await page.mouse.move(above.x + 8, above.y + above.height / 2);
  await page.evaluate(() => {
    // As fast as the row can come: the click follows it in the same moment.
    new MutationObserver((_, observer) => {
      const row = document.querySelector('[data-selection-row]');
      if (!row) return;
      observer.disconnect();
      const { left, top } = row.getBoundingClientRect();
      const under = document.elementFromPoint(left + 20, top + 15);
      document.body.dataset.taken = String(row.contains(under));
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.keyboard.press('Control+Shift+ArrowRight');
  await expect(row).toBeVisible();
  await page.mouse.down();
  await page.mouse.up();
  expect(await page.evaluate(() => document.body.dataset.taken)).toBe('false');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(row).toHaveCount(0);

  // A moment later it is a button like any other.
  await word(page, 'λυ4').dblclick();
  await mark.click();
  await expect(page.getByRole('menu')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(row).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(0);
});

test('in the edition editor it is the same', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await records.transcript('Row of an edition', { '1r': verses(2) });
  const slug = await records.edition(id, { '': verses(50) });
  await page.goto(`/editions/${slug}/edit`);
  await page.waitForLoadState('networkidle');
  const row = page.getByRole('toolbar', { name: ed.dialogs.insert.marks });

  await scrollTo(page, 20);
  for (const form of ['λυ21', 'λυ22']) {
    const next = await box(word(page, form));
    await page.mouse.dblclick(next.x + 6, next.y + next.height / 2);
    expect(await selected(page)).toBe(form);
    await expect(row).toBeVisible();
    const at = await box(row);
    expect(at.y + at.height).toBeLessThanOrEqual(next.y);
  }
  await expect(row.getByRole('button').first()).toHaveText(ed.register);
  await shot(page, 'row-edition');
  await expect(page.locator('.cm-content [class*=cm-mark-]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(row).toHaveCount(0);
});
