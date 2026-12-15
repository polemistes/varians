/**
 * Steps the browser specs share.
 */
import { expect, type Page } from '@playwright/test';
import { editor } from '../src/lib/strings/editor';

/**
 * In the Language window, once it is open: choose a language by its name as
 * the list gives it (or No Language), and set it.
 */
export async function setLanguage(page: Page, name: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: editor.language.title });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name }).check();
  await dialog.getByRole('button', { name: editor.language.set, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

/** Type into the text, starting where the caret is: nothing asks the language of the words. */
export async function typeFirstWords(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text);
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
