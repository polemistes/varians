/**
 * The language of the words in the workbench: nothing asks it of the words
 * typed and nothing in the text names it; Language…, in the Tools menu,
 * gives the whole text a language, then the selected words another; a word
 * typed takes its neighbour's; Language… takes the language away, which
 * undo gives back.
 */
import { expect, test } from '@playwright/test';
import { createDatabase, transcriptions, users, witnesses } from '@varians/db';
import { eq } from 'drizzle-orm';
import { s } from '../src/lib/strings/en';
import { editor } from '../src/lib/strings/editor';
import { workbench as w } from '../src/lib/strings/workbench';
import { setLanguage } from './helpers';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `language-${stamp}@example.org`;
const password = 'a long enough password';
const witnessName = `Codex Linguarum ${stamp}`;
let witnessSlug = '';
let transcriptionId = '';

/** The words of the transcript as saved, with their languages. */
async function savedWords(): Promise<[string, string | undefined][]> {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [row] = await db
    .select({ content: transcriptions.content })
    .from(transcriptions)
    .where(eq(transcriptions.id, transcriptionId));
  await pool.end();
  return row!.content.items.flatMap((i) => (i.kind === 'token' ? [[i.form, i.lang]] : []));
}

test.afterAll(async () => {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [witness] = await db.select().from(witnesses).where(eq(witnesses.slug, witnessSlug));
  if (witness) {
    await db.delete(transcriptions).where(eq(transcriptions.witnessId, witness.id));
    await db.delete(witnesses).where(eq(witnesses.id, witness.id));
  }
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

test('nothing asks the language of the words, and Language… gives it and takes it away', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1500, height: 950 });

  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Language Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));

  await page.goto('/witnesses/new');
  await page.waitForLoadState('networkidle');
  await page.locator('input[name=name]').fill(witnessName);
  await page.locator('input[name=siglum]').fill('L');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL(
    (url) => /^\/witnesses\/[^/]+$/.test(url.pathname) && url.pathname !== '/witnesses/new',
  );
  witnessSlug = new URL(page.url()).pathname.split('/').pop()!;
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Make New Transcript' }).first().click();
  const create = page.getByRole('dialog');
  await create.locator('input[name=name]').fill('Probatio');
  await create.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL(/\/transcriptions\/[^/]+$/);
  transcriptionId = new URL(page.url()).pathname.split('/').pop()!;
  await page.waitForLoadState('networkidle');

  const text = page.locator('.cm-content');
  const dialog = page.getByRole('dialog', { name: editor.language.title });
  const setButton = dialog.getByRole('button', { name: editor.language.set, exact: true });
  /** Language…, from the Tools menu. */
  async function openLanguage() {
    await page.getByRole('button', { name: w.tools.label, exact: true }).click();
    await page.getByRole('menuitem', { name: editor.language.item }).click();
    await expect(dialog).toBeVisible();
  }

  // Nothing above the text names a language, and the words typed are not asked one.
  await expect(page.getByRole('button', { name: editor.language.title, exact: true })).toHaveCount(
    0,
  );
  await text.click();
  await page.keyboard.type('arma virumque cano');
  await expect(text).toContainText('arma virumque cano');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.cm-content .cm-language-label')).toHaveCount(0);
  await expect.poll(savedWords, { timeout: 15_000 }).toEqual([
    ['arma', undefined],
    ['virumque', undefined],
    ['cano', undefined],
  ]);

  // With nothing selected, Language… is for every word of the text, and stands on No Language, which they share.
  await openLanguage();
  await expect(dialog).toContainText(editor.language.scopeText);
  await expect(dialog.getByRole('radio', { name: editor.language.none })).toBeChecked();
  await setLanguage(page, 'Latin');
  await expect(text).toBeFocused();
  await expect.poll(savedWords, { timeout: 15_000 }).toEqual([
    ['arma', 'la'],
    ['virumque', 'la'],
    ['cano', 'la'],
  ]);

  // With a word selected, it is for that word; the languages of the text come first after No Language.
  await page.locator('[data-token]', { hasText: 'virumque' }).dblclick();
  await openLanguage();
  await expect(dialog).toContainText(editor.language.scopeSelection(1));
  const radios = dialog.getByRole('radio');
  await expect(radios.nth(0)).toHaveAccessibleName(editor.language.none);
  await expect(radios.nth(1)).toHaveAccessibleName(/Latin/);
  await expect(radios.nth(1)).toBeChecked();
  await setLanguage(page, 'Ancient Greek');
  await expect.poll(savedWords, { timeout: 15_000 }).toEqual([
    ['arma', 'la'],
    ['virumque', 'grc'],
    ['cano', 'la'],
  ]);
  await expect(page.locator('.cm-content .cm-language-label')).toHaveCount(0);

  // A word typed takes the language of the word before it.
  await page.locator('[data-token]', { hasText: 'cano' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' bereshit');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(savedWords, { timeout: 15_000 }).toEqual([
    ['arma', 'la'],
    ['virumque', 'grc'],
    ['cano', 'la'],
    ['bereshit', 'la'],
  ]);

  // A language of one's own, by its tag, for the word selected.
  await page.locator('[data-token]', { hasText: 'bereshit' }).dblclick();
  await openLanguage();
  await dialog.getByRole('radio', { name: editor.language.other }).check();
  await dialog.getByLabel(editor.language.code).fill('hbo');
  await setButton.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(savedWords, { timeout: 15_000 }).toEqual([
    ['arma', 'la'],
    ['virumque', 'grc'],
    ['cano', 'la'],
    ['bereshit', 'hbo'],
  ]);

  // The words differ: nothing is chosen. No Language takes the language from every word, in one change that undo gives back.
  await page.locator('[data-token]', { hasText: 'arma' }).click();
  await openLanguage();
  await expect(dialog).toContainText(editor.language.scopeText);
  await expect(dialog.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(setButton).toBeDisabled();
  await setLanguage(page, editor.language.none);
  await expect(text).toBeFocused();
  await expect.poll(savedWords, { timeout: 15_000 }).toEqual([
    ['arma', undefined],
    ['virumque', undefined],
    ['cano', undefined],
    ['bereshit', undefined],
  ]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(savedWords, { timeout: 15_000 }).toEqual([
    ['arma', 'la'],
    ['virumque', 'grc'],
    ['cano', 'la'],
    ['bereshit', 'hbo'],
  ]);
});
