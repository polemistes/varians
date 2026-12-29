/**
 * The pages where records are edited: leaving the Edit page of a witness or
 * of a work with something unsaved asks first, and Save stays where it is
 * while a statement of rights is chosen; the button for files speaks the
 * language of the site and says nothing of files that are listed; Editions
 * leads to making one; and the login page is ready for the address.
 */
import { expect, test } from '@playwright/test';
import { s } from '../src/lib/strings/en';
import { pageStrings as p } from '../src/lib/strings/pages';
import { registry as r } from '../src/lib/strings/registry';
import { site } from '../src/lib/strings/site';
import { Records, shot } from './records';

const records = new Records('edit', ['1r']);

test.beforeAll(({ browser }) => records.make(browser));
test.afterAll(() => records.remove());

test('leaving an Edit page with something unsaved asks first', async ({ page }) => {
  test.setTimeout(60_000);
  await records.enter(page);
  const asked = page.getByRole('dialog', { name: s.leave.title });
  const leave = async () => {
    await page.getByRole('link', { name: site.nav.bibliography, exact: true }).first().click();
  };

  await page.goto(`/witnesses/${records.slug}/edit`);
  await page.waitForLoadState('networkidle');
  // A statement that forbids copying brings a line under it: Save stays where it is.
  const save = page
    .locator('form[action="?/images"]')
    .getByRole('button', { name: r.witness.imagesSave, exact: true });
  const hint = page.getByText(p.rights.notCopyable, { exact: true });
  const before = (await save.boundingBox())!;
  await expect(hint).toBeHidden();
  const rights = page.getByLabel(r.witness.imageRights);
  await rights.selectOption({ label: 'Copyright Not Evaluated' });
  await expect(hint).toBeVisible();
  expect((await save.boundingBox())!.y).toBe(before.y);
  await shot(page, 'rights');

  await leave();
  await expect(asked).toBeVisible();
  await asked.getByRole('button', { name: s.leave.stay, exact: true }).click();
  await expect(rights).not.toHaveValue('');
  await save.click();
  await expect(page.getByText(r.witness.imagesSaved)).toBeVisible();
  // Saved, and what is changed and changed back, is nothing to ask about.
  const name = page.locator('input[name=name]');
  await name.fill('Another name');
  await name.fill(records.witnessName);
  await leave();
  await page.waitForURL('**/bibliography');

  await page.goto(`/works/${records.slug}/edit`);
  await page.waitForLoadState('networkidle');
  await page.locator('input[name=author]').fill('Aristophanes');
  await leave();
  await expect(asked).toBeVisible();
  await asked.getByRole('button', { name: s.leave.leave, exact: true }).click();
  await page.waitForURL('**/bibliography');
});

test('files are chosen with a button of the site', async ({ page }) => {
  await records.enter(page);
  await page.goto(`/witnesses/${records.slug}/pages`);
  await page.waitForLoadState('networkidle');
  const add = page.locator('section').filter({ hasText: p.upload.title }).first();
  const field = add.locator('input[type=file]');
  const chooser = page.waitForEvent('filechooser');
  await add.getByText(p.upload.choose, { exact: true }).click();
  await (
    await chooser
  ).setFiles([
    { name: '2v.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') },
    { name: '3r.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') },
  ]);
  await expect(add).toContainText('2v.jpg');
  // The browser's own button, which would say that none is chosen, is not to be seen.
  expect((await field.boundingBox())!.width).toBeLessThanOrEqual(1);
  await shot(page, 'files');

  // Where one file is chosen for a form, its name stands beside the button.
  await page.goto('/import');
  await page.waitForLoadState('networkidle');
  await page.locator('input[type=file]').setInputFiles({
    name: 'lysistrata.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('x'),
  });
  await expect(page.getByText('lysistrata.zip', { exact: true })).toBeVisible();
});

test('Editions leads to making one, for those logged in', async ({ page, browser }) => {
  await records.enter(page);
  await page.goto('/editions');
  await page.getByRole('link', { name: site.editions.newEdition, exact: true }).click();
  await page.waitForURL('**/editions/new');
  const visitor = await browser.newPage();
  await visitor.goto('/editions');
  await expect(visitor.getByRole('heading', { name: site.editions.title })).toBeVisible();
  await expect(visitor.getByRole('link', { name: site.editions.newEdition })).toHaveCount(0);

  // One types at once on arriving, by the address or by the link.
  await visitor.goto('/login');
  await expect(visitor.getByLabel(s.auth.email)).toBeFocused();
  await visitor.goto('/editions');
  await visitor.waitForLoadState('networkidle');
  await visitor.getByRole('link', { name: s.shell.logIn, exact: true }).first().click();
  await expect(visitor.getByLabel(s.auth.email)).toBeFocused();
  await visitor.close();
});
