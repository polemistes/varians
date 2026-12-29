/**
 * A window opened from a menu has the focus in its field and keeps it, on
 * however slow a machine: the menu that is still closing takes nothing back,
 * neither when it hands on its focus nor when the pointer leaves its item.
 * The browser is slowed, and closing menus are held on the screen for longer
 * than they ever are, so that what depends on their being gone in time fails.
 */
import { expect as waiting, test, type Locator, type Page } from '@playwright/test';
import { editor as ed, objectStrings as obj } from '../src/lib/strings/editor';
import { pageStrings as p } from '../src/lib/strings/pages';
import { recordActions as ra } from '../src/lib/strings/record-actions';
import { registry as r } from '../src/lib/strings/registry';
import { workbench as w } from '../src/lib/strings/workbench';
import { openTranscript, Records, word } from './records';

const records = new Records('menus', ['1r', '1v']);
/** The machine the tests run on may be slow itself. */
const expect = waiting.configure({ timeout: 20_000 });

test.beforeAll(({ browser }) => records.make(browser));
test.afterAll(() => records.remove());
test.beforeEach(({ page }) => records.enter(page));

/** From now on the browser is slow, and a menu takes a second and a half to go. */
async function slow(page: Page) {
  await page.addStyleTag({
    content: `@keyframes held { to { outline-color: transparent } }
      [role='menu'][data-state='closed'] { animation: held 1.5s !important }`,
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
}

/** Choose an item of the menu that is open with the pointer, which then goes elsewhere. */
async function choose(page: Page, item: Locator) {
  const at = (await item.boundingBox())!;
  await item.click();
  await page.mouse.move(at.x - 60, at.y + 90, { steps: 4 });
}

/** The field of the window has the focus, and still has it when the menu has long gone. */
async function keepsFocus(page: Page, field: Locator) {
  await expect(field).toBeFocused();
  await page.mouse.move(420, 300, { steps: 4 });
  await expect(field).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(field).toBeFocused();
}

const close = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
};

test('the windows of the workbench', async ({ page }) => {
  test.setTimeout(150_000);
  const id = await records.transcript(
    'Menus',
    { '1r': [['1', 'ἀλλʼ εἴ τις γρ εἰς βακχεῖον'], 'αὐτὰς ἐκάλεσεν'] },
    true,
  );
  await openTranscript(page, id);
  await slow(page);
  const dialog = (name: string) => page.getByRole('dialog', { name });

  const insert = page.getByRole('button', { name: w.insert.label, exact: true });
  await word(page, 'τις').click();
  await insert.click();
  await choose(page, page.getByRole('menuitem', { name: w.insert.note }));
  await keepsFocus(page, dialog(obj.kinds.note!).getByLabel(obj.note));
  await close(page);

  // The same with the keys: the pointer is elsewhere, and the menu closes no sooner.
  await insert.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: w.insert.note })).toBeFocused();
  await page.keyboard.press('Enter');
  await keepsFocus(page, dialog(obj.kinds.note!).getByLabel(obj.note));
  await close(page);

  await word(page, 'γρ').dblclick();
  await page.getByRole('button', { name: w.marks.label, exact: true }).click();
  await choose(page, page.getByRole('menuitemcheckbox', { name: w.marks.abbreviation }));
  await keepsFocus(page, dialog(w.abbreviation.title).getByLabel(w.abbreviation.written));
  await close(page);

  const tools = page.getByRole('button', { name: w.tools.label, exact: true });
  for (const [item, title] of [
    [w.tools.import, w.importer.title],
    [w.tools.numberLines, w.numbering.title],
    [ed.language.item, ed.language.title],
  ] as const) {
    await tools.click();
    await choose(page, page.getByRole('menuitem', { name: item, exact: true }));
    // The first field of the window: a choice, or the one chosen of several.
    const inside = dialog(title).locator('input:focus, select:focus, textarea:focus');
    await expect(inside).toHaveCount(1);
    await keepsFocus(page, inside);
    await close(page);
  }

  for (const [item, title, field] of [
    [ra.transcription.settings, w.settings.title, w.settings.name],
    [ra.transcription.copy, r.copy.transcriptionTitle, r.copy.name],
  ] as const) {
    await page.getByRole('button', { name: ra.menu, exact: true }).click();
    await choose(page, page.getByRole('menuitem', { name: item }));
    await keepsFocus(page, dialog(title).getByRole('textbox', { name: field, exact: true }));
    await close(page);
    // The window gives the focus back to the button of the menu it was opened from.
    await expect(page.getByRole('button', { name: ra.menu, exact: true })).toBeFocused();
  }
});

test('the windows of the edition editor, and of a page', async ({ page }) => {
  test.setTimeout(150_000);
  const id = await records.transcript('Menus of an edition', { '1r': [['1', 'ἀλλʼ εἴ τις']] });
  const slug = await records.edition(id, { '': [['1', 'ἀλλʼ εἴ τις εἰς βακχεῖον']] });
  await page.goto(`/editions/${slug}/edit`);
  await page.waitForLoadState('networkidle');
  await slow(page);
  await word(page, 'τις').click();
  const insert = page.getByRole('button', { name: ed.dialogs.insert.menu, exact: true });

  await insert.click();
  await choose(page, page.getByRole('menuitem', { name: `${ed.dialogs.insert.head}…` }));
  const heading = page.getByRole('dialog', { name: ed.dialogs.insert.title });
  await keepsFocus(page, heading.getByLabel(ed.dialogs.insert.text, { exact: true }));
  await close(page);

  await insert.click();
  await choose(page, page.getByRole('menuitem', { name: `${ed.dialogs.insert.speaker}…` }));
  const speaker = page.getByRole('dialog', { name: ed.dialogs.speaker.title });
  await keepsFocus(page, speaker.getByRole('combobox'));
  await close(page);

  await insert.click();
  await choose(page, page.getByRole('menuitem', { name: ed.dialogs.insert.conjecture }));
  const conjecture = page.getByRole('dialog', { name: ed.conjecture.title });
  await keepsFocus(page, conjecture.getByLabel(ed.conjecture.reading, { exact: true }));
  await close(page);

  // The menu of a page's card: a window, and the field in the card itself.
  await page.goto(`/witnesses/${records.slug}/pages`);
  await page.waitForLoadState('networkidle');
  await slow(page);
  const menu = page.getByRole('button', { name: p.card.menu('1r'), exact: true });
  await menu.click();
  await choose(page, page.getByRole('menuitem', { name: p.menu.properties }));
  const properties = page.getByRole('dialog', { name: p.properties.title('1r') });
  await keepsFocus(page, properties.locator('input:focus, select:focus, textarea:focus'));
  await close(page);
  await expect(menu).toBeFocused();
  await menu.click();
  await choose(page, page.getByRole('menuitem', { name: p.menu.rename }));
  await keepsFocus(page, page.getByLabel(p.card.renameField, { exact: true }));
});
