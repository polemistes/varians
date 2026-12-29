/**
 * The form of a witness and the page made from it: the catalogue number
 * beside the shelfmark, the schemes of the identifiers in a witness's order,
 * what the label of a hand is for, and the diplomatic form explained where it
 * is asked for; and the guide, in the menu under one's name, from the page of
 * the witness and from the workbench. The pages of a witness are given there
 * as ranges, with those that lack an image. Screenshots go to SHOTS_DIR (or E2E_SHOTS) when one is set.
 */
import { expect, test, type Page } from '@playwright/test';
import { newId } from '@varians/core';
import { createDatabase, pages, transcriptions, users, witnesses } from '@varians/db';
import { eq } from 'drizzle-orm';
import { s } from '../src/lib/strings/en';
import { registry as r } from '../src/lib/strings/registry';
import { site } from '../src/lib/strings/site';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `witness-page-${stamp}@example.org`;
const password = 'a long enough password';
const witnessName = `Codex Descriptus ${stamp}`;
const shots = process.env.SHOTS_DIR ?? process.env.E2E_SHOTS;

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

test.afterAll(async () => {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [witness] = await db.select().from(witnesses).where(eq(witnesses.name, witnessName));
  if (witness) {
    await db.delete(transcriptions).where(eq(transcriptions.witnessId, witness.id));
    await db.delete(witnesses).where(eq(witnesses.id, witness.id));
  }
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

test('a witness is described on its form and shown so on its page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Witness Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));

  await page.goto('/witnesses/new');
  await page.waitForLoadState('networkidle');
  await page.locator('input[name=name]').fill(witnessName);
  await page.locator('input[name=siglum]').fill('D');

  // The catalogue number stands on one line with the shelfmark, right of it.
  const shelfmark = page.getByLabel(r.witness.shelfmark, { exact: true });
  const number = page.getByLabel(r.witness.catalogueNumber, { exact: true });
  await shelfmark.fill('Pal. gr. 67');
  await number.fill('32448');
  const [left, right] = [await shelfmark.boundingBox(), await number.boundingBox()];
  expect(right!.y).toBe(left!.y);
  expect(right!.x).toBeGreaterThan(left!.x);

  // A witness's identifiers begin with Diktyon and have the CTS URN last before Other.
  await page.getByRole('button', { name: r.identifiers.add }).click();
  const scheme = page.getByLabel(r.identifiers.schemeOf(''), { exact: true });
  await expect(scheme).toHaveValue('diktyon');
  await expect(scheme.locator('option')).toHaveText(
    ['diktyon', 'trismegistos', 'wikidata', 'viaf', 'url', 'cts', 'other'].map(
      (key) => r.identifiers.schemes[key]!,
    ),
  );

  // The hands say what a label is for before there is any.
  await expect(page.getByText(r.witness.handsHint)).toBeVisible();
  await page.getByRole('button', { name: r.witness.addHand }).click();
  await page.getByLabel(r.witness.handLabel, { exact: true }).fill('m1');
  await shot(page, 'witness-form');
  await page.getByRole('button', { name: r.witness.create, exact: true }).click();
  await page.waitForURL(
    (url) => /^\/witnesses\/[^/]+$/.test(url.pathname) && url.pathname !== '/witnesses/new',
  );
  await page.waitForLoadState('networkidle');

  // On the page: the catalogue number under its name, and the hand with a space before what it is.
  const description = page.locator('dl').first();
  await expect(description).toContainText(r.witness.catalogueNumber);
  await expect(description).toContainText('32448');
  expect(await description.getByRole('listitem').innerText()).toBe(
    `m1 (${r.witness.handMainShort})`,
  );
  await shot(page, 'witness-page');

  // Its pages, as ranges: flyleaves and folios both numbered from 1r, and two pages without an image.
  const { db, pool } = createDatabase(DATABASE_URL);
  const [witness] = await db.select().from(witnesses).where(eq(witnesses.name, witnessName));
  const labels = ['Front cover', '1r', '1v', 'Ir', 'Iv'];
  for (let n = 1; n <= 24; n++) labels.push(`${n}r`, `${n}v`);
  const setImages = (bare: string[]) =>
    db.transaction(async (tx) => {
      await tx.delete(pages).where(eq(pages.witnessId, witness!.id));
      await tx.insert(pages).values(
        labels.map((label, i) => ({
          id: newId(),
          witnessId: witness!.id,
          label,
          position: i + 1,
          imageKind: bare.includes(label) ? null : ('iiif' as const),
          imageIiif: bare.includes(label) ? null : `https://iiif.example.org/${i}`,
        })),
      );
    });
  const section = page.getByRole('region', { name: r.witness.pages });
  await setImages([]);
  await page.reload();
  await expect(section).toContainText(
    `Front cover, 1r-1v, Ir-Iv, 1r-24v. ${r.witness.allWithImages(labels.length)}`,
  );
  await setImages(['Front cover', '23v', '24r', '24v']);
  await page.reload();
  await expect(section).toContainText(
    `Front cover, 1r-1v, Ir-Iv, 1r-24v. ${r.witness.withoutImage} Front cover, 23v-24v.`,
  );
  await expect(section.getByRole('listitem')).toHaveCount(0);
  await section.scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');
  await shot(page, 'pages-as-ranges');
  await pool.end();

  // The box for the diplomatic form says what it is, and that nothing is decided for good.
  await page.getByRole('button', { name: r.witness.newTranscription }).first().click();
  const dialog = page.getByRole('dialog', { name: r.witness.newTranscriptionTitle });
  await expect(dialog.getByRole('checkbox', { name: r.transcription.keepsWritten })).toBeVisible();
  await expect(dialog.getByText(r.transcription.keepsWrittenHint)).toBeVisible();
  await shot(page, 'new-transcript');
  await dialog.getByRole('button', { name: r.transcription.create, exact: true }).click();
  await page.waitForURL(/\/transcriptions\/[^/]+$/);
  await page.waitForLoadState('networkidle');

  // From the workbench the guide opens at Transcribing, in a new tab: the transcript stays where it was.
  const guideItem = page.getByRole('menuitem', { name: site.guide.title, exact: true });
  await page.getByRole('button', { name: s.shell.userMenu }).click();
  await shot(page, 'guide-in-menu');
  const opened = page.waitForEvent('popup');
  await guideItem.click();
  const guide = await opened;
  await expect(guide).toHaveURL(/\/guide#transcribing$/);
  await expect(guide.getByRole('heading', { name: 'Transcribing', exact: true })).toBeInViewport();
  await guide.close();
  await expect(page).toHaveURL(/\/transcriptions\/[^/]+$/);

  // From any other page it opens at its beginning, in the same tab.
  await page.goto('/witnesses');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: s.shell.userMenu }).click();
  await guideItem.click();
  await expect(page).toHaveURL(/\/guide$/);
});
