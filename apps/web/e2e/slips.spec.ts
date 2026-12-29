/**
 * What goes wrong under one's hand in the workbench, and what becomes of it.
 * A whole page unassigned by a stray click is told of, on whatever page one
 * is, and taken back as it was; a name typed into a word comes out of it; a
 * note never divides a word; a title takes the number of a verse nowhere; a
 * wrong normalized form is not proposed again once it is corrected, and can
 * be forgotten; what was remembered of an abbreviation makes one; and what is
 * typed in one form of a word leaves the other as it was.
 */
import { expect, test, type Page } from '@playwright/test';
import { objectStrings as obj } from '../src/lib/strings/editor';
import { workbench as w } from '../src/lib/strings/workbench';
import { line, openTranscript, Records, saved, selectionRow, shot, word } from './records';

const records = new Records('slips', ['1r', '1v']);

test.beforeAll(({ browser }) => records.make(browser));
test.afterAll(() => records.remove());
test.beforeEach(({ page }) => records.enter(page));

const labels = (page: Page) => page.locator('.cm-segment-label');

test('a page unassigned by one click is told of and taken back as it was', async ({ page }) => {
  test.setTimeout(90_000);
  const id = await records.transcript('Page', {
    '1r': [
      ['1', '°λυ χαῖρʼ ὦ φίλη'],
      ['2', '°κα καὶ σύ γʼ ὦ Λυσιστράτη'],
      ['3', 'τί συντετάραξαι °λυ ἀλλʼ ὦ'],
    ],
    '1v': [['4', 'μὴ σκυθρώπαζʼ ὦ τέκνον']],
  });
  await openTranscript(page, id);
  const before = await records.stored(id);
  const unassigned = page.locator('.cm-content .cm-unassigned');
  const out = page.getByRole('alert').filter({ hasText: w.unassign.out(12, 3) });
  const undo = out.getByRole('button', { name: w.unassign.undo, exact: true });
  const unassign = selectionRow(page).getByRole('button', {
    name: w.toolbar.unassign,
    exact: true,
  });

  // A name alone is said in the status line, as ever.
  await word(page, 'φίλη').dblclick();
  await page.keyboard.press('Alt+l');
  await expect(unassigned).toHaveCount(4);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.keyboard.press('Alt+l');

  await line(page, 0).click();
  await page.keyboard.press('Control+a');
  await unassign.click();
  await expect(unassigned).toHaveCount(15);
  await expect(out).toBeVisible();
  await shot(page, 'taken-out');

  // It stays while one goes on with another page, and what is done there stays when it is taken back.
  await page.getByRole('button', { name: w.pages.next }).click();
  await word(page, 'τέκνον').dblclick();
  await page.keyboard.type('τέκνα');
  await expect(out).toBeVisible();
  await undo.click();
  await expect(out).toHaveCount(0);
  await saved(page);
  expect(await records.stored(id)).toEqual([...before.slice(0, 3), '4: μὴ σκυθρώπαζʼ ὦ τέκνα']);

  // The pressed button gives back what it took, and the names among the words stay out.
  await page.getByRole('button', { name: w.pages.previous }).click();
  await line(page, 0).click();
  await page.keyboard.press('Control+a');
  await unassign.click();
  await expect(out).toBeVisible();
  await unassign.click();
  await expect(out).toHaveCount(0);
  await expect(unassigned).toHaveText(['λυ', 'κα', 'λυ']);
  await saved(page);
  expect((await records.stored(id)).slice(0, 3)).toEqual(before.slice(0, 3));
});

test('a name typed into a word comes out of it, and a note stands after its word', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const id = await records.transcript('Between', {
    '1r': [
      ['15', 'μὲν ἥκουσιν. ἀλλʼ ὦ φιλτάτη'],
      ['16', 'ἐλθεῖν γυναιξί λυσις'],
    ],
  });
  await openTranscript(page, id);
  const status = page.getByRole('status').first();
  /** The caret in a word, so many letters from its end, as a click beside the space puts it. */
  const caretIn = async (form: string, fromEnd: number) => {
    await word(page, form).dblclick();
    await page.keyboard.press('ArrowRight');
    for (let k = 0; k < fromEnd; k++) await page.keyboard.press('ArrowLeft');
  };
  const before = await records.tokens(id);

  await caretIn('ἀλλʼ', 1);
  await page.keyboard.type('κα ');
  await page.keyboard.press('Alt+l');
  await expect(line(page, 0)).toHaveText('μὲν ἥκουσιν. ἀλλʼ κα ὦ φιλτάτη');
  await expect(status).toContainText(w.unassign.done('κα', 1, true));
  // One goes on after the name.
  await page.keyboard.type('δʼ ');
  await expect(line(page, 0)).toHaveText('μὲν ἥκουσιν. ἀλλʼ κα δʼ ὦ φιλτάτη');

  await caretIn('ἐλθεῖν', 5);
  await page.keyboard.type('λυ ');
  await page.keyboard.press('Alt+l');
  await expect(line(page, 1)).toHaveText('λυ ἐλθεῖν γυναιξί λυσις');
  await expect(labels(page)).toHaveText(['15', '16']);
  // One step back, and it is as it was typed.
  await page.keyboard.press('Control+z');
  await expect(line(page, 1)).toHaveText('ἐλυ λθεῖν γυναιξί λυσις');
  await page.keyboard.press('Control+Shift+Z');

  // With nothing typed the key is for the word the caret is in.
  await word(page, 'γυναιξί').click();
  await page.keyboard.press('Alt+l');
  await expect(status).toContainText(w.unassign.done('γυναιξί', 1, true));
  await page.keyboard.press('Alt+l');
  await saved(page);
  expect(await records.stored(id)).toEqual([
    '15: μὲν ἥκουσιν. ἀλλʼ [κα] δʼ ὦ φιλτάτη',
    '16: [λυ] ἐλθεῖν γυναιξί λυσις',
  ]);
  const after = await records.tokens(id);
  for (const token of before) expect(after.find((t) => t.id === token.id)?.form).toBe(token.form);

  const insert = async (item: string) => {
    await page.getByRole('button', { name: w.insert.label, exact: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await caretIn('λυσις', 3);
  await insert(w.insert.note);
  const note = page.getByRole('dialog', { name: obj.kinds.note! });
  await expect(note.getByLabel(obj.note)).toBeFocused();
  await page.keyboard.type('in the right margin');
  await note.getByRole('button', { name: obj.save }).click();
  await expect(line(page, 1)).toHaveText('λυ ἐλθεῖν γυναιξί λυσις note');
  // A gap may stand within a word.
  await caretIn('φιλτάτη', 3);
  await insert(w.insert.gapHint);
  await expect(line(page, 0)).toHaveText('μὲν ἥκουσιν. ἀλλʼ κα δʼ ὦ φιλτ [...] άτη');
  await saved(page);
});

test('a title typed before the first verse leaves the number to the verse', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await records.transcript('Title', {
    '1r': [
      ['1', 'ἀλλʼ εἴ τις'],
      ['2', 'ἢ ʼς Πανός'],
    ],
  });
  await openTranscript(page, id);
  await line(page, 0).click();
  await page.keyboard.press('Home');
  await page.keyboard.type('Ἀριστοφάνους Λυσιστράτη');
  await page.keyboard.press('Enter');
  await line(page, 0).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await selectionRow(page).getByRole('button', { name: w.toolbar.unassign, exact: true }).click();
  await expect(line(page, 1)).toHaveText('ἀλλʼ εἴ τις');
  await expect(page.locator('.cm-content .cm-unassigned')).toHaveCount(2);
  await expect(labels(page)).toHaveText(['1', '2']);
  const number = (await labels(page).first().boundingBox())!;
  const verse = (await line(page, 1).boundingBox())!;
  expect(Math.abs(number.y + number.height / 2 - verse.y - verse.height / 2)).toBeLessThan(8);
  await shot(page, 'title');
  await saved(page);
  expect(await records.stored(id)).toEqual([
    '1: [Ἀριστοφάνους] [Λυσιστράτη] ἀλλʼ εἴ τις',
    '2: ἢ ʼς Πανός',
  ]);
});

test('the normalized form typed last is remembered, and a pair can be forgotten', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const id = await records.transcript(
    'Memory',
    {
      '1r': [
        ['11', 'καὶ μὲν ὦ γρ τί'],
        ['12', 'σὺ μὲν εἰ γρ ἆρα γρ'],
      ],
    },
    true,
  );
  await openTranscript(page, id);
  const form = (name: string) => page.getByRole('button', { name, exact: true });
  const proposals = page.getByRole('button', { name: /^Normalized Forms Proposed/ });
  const dialog = page.getByRole('dialog', { name: w.proposals.title });
  const remembered = page.waitForResponse.bind(page);
  const memory = (r: { url(): string }) => r.url().endsWith('/memory');
  /** Type a form over a word, and leave the word, so that the form is remembered. */
  const typeOver = async (was: string, is: string) => {
    await word(page, was).dblclick();
    await page.keyboard.type(is);
    const answer = remembered(memory);
    await page.keyboard.press('Home');
    await answer;
  };

  await form(w.form.read).click();
  // A slip: the wrong word was typed over. The other μὲν would be made the same.
  await typeOver('μὲν', 'παρὰ');
  await expect(proposals).toHaveText(w.status.proposals(1));
  // Typed back, it is as the witness writes it, and nothing is proposed for it.
  await typeOver('παρὰ', 'μὲν');
  await expect(proposals).toHaveCount(0);
  await saved(page);
  await openTranscript(page, id);
  await expect(line(page, 0)).toHaveText('καὶ μὲν ὦ γρ τί');
  await expect(proposals).toHaveCount(0);

  // Undone, a slip leaves what was remembered before it.
  await form(w.form.read).click();
  await typeOver('γρ', 'γὰρ');
  await expect(proposals).toHaveText(w.status.proposals(2));
  await typeOver('γρ', 'γε');
  await page.keyboard.press('Control+z');
  await expect(line(page, 1)).toHaveText('σὺ μὲν εἰ γρ ἆρα γρ');
  await proposals.click();
  await expect(dialog.getByRole('row', { name: /γὰρ/ })).toHaveCount(2);
  await expect(dialog.getByRole('row', { name: /γε/ })).toHaveCount(0);
  await shot(page, 'proposals');

  // Forgotten, the pair is gone from the window and from the memory of the transcript.
  const forgotten = remembered(memory);
  await dialog
    .getByRole('button', { name: w.proposals.forgetOf('γρ', 'γὰρ') })
    .first()
    .click();
  await expect(dialog).toContainText(w.proposals.empty);
  expect(((await (await forgotten).json()) as { memory: unknown }).memory).toEqual([
    { form: 'μὲν', norm: 'μὲν', count: 1 },
  ]);
  await dialog.getByRole('button', { name: w.proposals.cancel, exact: true }).click();
  await expect(proposals).toHaveCount(0);
});

test('the tools for mapping say what to do first', async ({ page }) => {
  const id = await records.transcript('Mapping', { '1r': ['ἀλλʼ εἴ τις', 'εἰς βακχεῖον'] });
  await openTranscript(page, id);
  const lines = page.getByRole('button', { name: w.facsimile.mapLines, exact: true });
  await lines.click();
  await expect(page.getByText(w.facsimile.drawPrompt.caretLine)).toBeVisible();
  await line(page, 0).click();
  await page.keyboard.press('Control+a');
  await expect(page.getByText(w.facsimile.drawPrompt.lines(2))).toBeVisible();
  // On a page without words there is nothing to draw around yet.
  await page.getByRole('button', { name: w.pages.next }).click();
  await lines.click();
  await expect(page.getByText(w.facsimile.drawPrompt.noLines)).toBeVisible();
  await expect(lines).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: w.facsimile.mapSelection, exact: true }).click();
  await expect(page.getByText(w.facsimile.drawPrompt.noWords)).toBeVisible();
  await page.getByRole('button', { name: w.pages.previous }).click();
  await word(page, 'τις').dblclick();
  await expect(page.getByText(w.facsimile.drawPrompt.noWords)).toHaveCount(0);
  await lines.click();
  await expect(page.getByText(w.facsimile.drawPrompt.lines(1))).toBeVisible();
  await expect(lines).toHaveAttribute('aria-pressed', 'true');
});

test('a pair remembered of an abbreviation makes the next word one', async ({ page }) => {
  test.setTimeout(60_000);
  const id = await records.transcript(
    'Abbreviations',
    {
      '1r': [
        ['8', 'πρὸς γὰρ ὦ'],
        ['12', 'τὸ γρ εἰ'],
      ],
    },
    true,
  );
  await openTranscript(page, id);
  await word(page, 'γὰρ').dblclick();
  await page.keyboard.press('Control+Shift+b');
  const window = page.getByRole('dialog', { name: w.abbreviation.title });
  await window.getByLabel(w.abbreviation.written, { exact: true }).fill('γρ');
  await page.keyboard.press('Enter');
  const marks = page.locator('.cm-content .cm-mark-abbr');
  await expect(marks).toHaveCount(1);
  await page.getByRole('button', { name: w.status.proposals(1) }).click();
  await page.getByRole('button', { name: w.proposals.accept(1) }).click();
  await expect(marks).toHaveCount(2);
  // What is said of it lies beside the buttons of the image, not on them.
  const said = (await page
    .getByText(w.proposals.accepted(1), { exact: true })
    .locator('..')
    .boundingBox())!;
  const fit = page.getByRole('button', { name: w.facsimile.controls.fit, exact: true });
  expect(said.x + said.width).toBeLessThan((await fit.boundingBox())!.x);
  await shot(page, 'abbreviations');
  await saved(page);
  const abbreviated = (await records.tokens(id)).filter((t) => t.form === 'γρ');
  expect(abbreviated.map(({ norm, marks }) => ({ norm, marks }))).toEqual(
    Array(2).fill({ norm: 'γὰρ', marks: [{ kind: 'abbr', attrs: { expan: 'γὰρ' } }] }),
  );
});

test('the letters of a word changed in one form are what they were in the other, and words are added and deleted in both', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const id = await records.transcript(
    'Forms',
    {
      '1r': [
        ['21', 'καὶ καρδίαν ἔχει τί'],
        ['22', 'σὺ μὲν οὖν'],
      ],
    },
    true,
  );
  await openTranscript(page, id);
  const show = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const first = line(page, 0);

  // What the scribe writes over what is read.
  await word(page, 'καρδίαν').dblclick();
  await page.keyboard.type('κρδίαν');
  await expect(first).toHaveText('καὶ κρδίαν ἔχει τί');
  await page.keyboard.press('End');
  // A word added, with a slip put right on the way.
  await page.keyboard.type(' νῦγ');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('ν');
  await show(w.form.read);
  await expect(first).toHaveText('καὶ καρδίαν ἔχει τί νῦν');
  await shot(page, 'two-forms');

  // The other way about: a word read otherwise, one deleted, one added.
  await word(page, 'ἔχει').dblclick();
  await page.keyboard.type('ἔχεις');
  await word(page, 'τί').dblclick();
  await page.keyboard.press('Delete');
  await line(page, 1).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' γάρ');
  await show(w.form.written);
  await expect(first).toHaveText('καὶ κρδίαν ἔχει νῦν');
  await expect(line(page, 1)).toHaveText('σὺ μὲν οὖν γάρ');
  await saved(page);
  expect((await records.tokens(id)).map((t) => [t.form, t.norm ?? t.form])).toEqual([
    ['καὶ', 'καὶ'],
    ['κρδίαν', 'καρδίαν'],
    ['ἔχει', 'ἔχεις'],
    ['νῦν', 'νῦν'],
    ['σὺ', 'σὺ'],
    ['μὲν', 'μὲν'],
    ['οὖν', 'οὖν'],
    ['γάρ', 'γάρ'],
  ]);
});
