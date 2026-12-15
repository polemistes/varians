/**
 * Managing the pages of a witness from the transcription workbench: the
 * Pages tab, pages added by their labels, an image given from a card and
 * from the facsimile pane without a word on rights, an image moved to
 * another page, a run of images shifted by one page, and the rights of the
 * images: the witness's, and one image's own in Image Properties. In
 * another test, images added to the pages without an image at once, an image
 * dragged from one card to another, and the slider that sets how wide the
 * cards are. Screenshots go to SHOTS_DIR (or E2E_SHOTS) when one is set.
 */
import { expect, test, type Page } from '@playwright/test';
import { newId } from '@varians/core';
import sharp from 'sharp';
import {
  createDatabase,
  pages as pagesTable,
  transcriptions,
  users,
  witnesses,
  zones,
} from '@varians/db';
import { and, asc, eq } from 'drizzle-orm';
import { s } from '../src/lib/strings/en';
import { pageStrings as t } from '../src/lib/strings/pages';
import { registry as r } from '../src/lib/strings/registry';
import { workbench as w } from '../src/lib/strings/workbench';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `pages-${stamp}@example.org`;
const bulkEmail = `pages-bulk-${stamp}@example.org`;
const password = 'a long enough password';
const witnessName = `Codex Paginarum ${stamp}`;
const bulkName = `Codex Congestus ${stamp}`;
const shots = process.env.SHOTS_DIR ?? process.env.E2E_SHOTS;
let witnessSlug = '';
let bulkSlug = '';

/** A small PNG whose width tells it apart, and whose name sorts by its width. */
async function image(width: number): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const buffer = await sharp({
    create: { width, height: 300, channels: 3, background: { r: 230, g: 220, b: 190 } },
  })
    .png()
    .toBuffer();
  return { name: `scan-${width}.png`, mimeType: 'image/png', buffer };
}

/** In the dialog for one page's image: the file, and the upload. It asks nothing about rights. */
async function uploadInDialog(
  page: Page,
  label: string,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const dialog = page.getByRole('dialog', { name: t.image.addTitle(label) });
  await dialog.locator('input[type=file]').setInputFiles(file);
  await expect(dialog.getByLabel(t.rights.statement)).toHaveCount(0);
  await dialog.getByRole('button', { name: t.image.submit }).click();
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

/** The pages of the witness as label and image width, from the database. */
async function widths(slug = witnessSlug): Promise<[string, number | null][]> {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [witness] = await db.select().from(witnesses).where(eq(witnesses.slug, slug));
  const rows = await db
    .select({ label: pagesTable.label, width: pagesTable.imageWidth })
    .from(pagesTable)
    .where(eq(pagesTable.witnessId, witness!.id))
    .orderBy(asc(pagesTable.position));
  await pool.end();
  return rows.map((r) => [r.label, r.width]);
}

test.afterAll(async () => {
  const { db, pool } = createDatabase(DATABASE_URL);
  for (const slug of [witnessSlug, bulkSlug]) {
    const [witness] = await db.select().from(witnesses).where(eq(witnesses.slug, slug));
    if (witness) {
      await db.delete(transcriptions).where(eq(transcriptions.witnessId, witness.id));
      await db.delete(witnesses).where(eq(witnesses.id, witness.id));
    }
  }
  for (const address of [email, bulkEmail]) await db.delete(users).where(eq(users.email, address));
  await pool.end();
});

/** Registers a maintainer, makes a witness with a transcript and opens the transcript; gives the witness's slug. */
async function startTranscript(page: Page, address: string, name: string): Promise<string> {
  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Pages Tester');
  await page.getByLabel(s.auth.email).fill(address);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));

  await page.goto('/witnesses/new');
  await page.waitForLoadState('networkidle');
  await page.locator('input[name=name]').fill(name);
  await page.locator('input[name=siglum]').fill('P');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL(
    (url) => /^\/witnesses\/[^/]+$/.test(url.pathname) && url.pathname !== '/witnesses/new',
  );
  const slug = new URL(page.url()).pathname.split('/').pop()!;
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Make New Transcript' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[name=name]').fill('Probatio');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL(/\/transcriptions\/[^/]+$/);
  await page.waitForLoadState('networkidle');
  return slug;
}

test('pages are managed from the transcription workbench', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1500, height: 950 });

  // A maintainer: whoever registers the witness.
  witnessSlug = await startTranscript(page, email, witnessName);

  // A witness with neither pages nor text: the transcript opens on the Pages tab, with no page chooser.
  const pane = page.getByRole('complementary', { name: w.pane.label });
  await expect(pane.getByRole('tab', { name: w.pane.pages })).toHaveAttribute(
    'data-state',
    'active',
  );
  await expect(page.getByRole('button', { name: w.pages.choose })).toHaveCount(0);
  await expect(pane.getByText(t.panel.empty)).toBeVisible();

  // Pages by their labels.
  await pane.getByRole('button', { name: t.panel.addPages }).click();
  await pane.getByLabel(t.add.labels).fill('1r-2v');
  await pane.getByRole('button', { name: t.add.submit(4) }).click();
  const grid = pane.getByRole('list', { name: t.gridLabel });
  await expect(grid.getByRole('listitem')).toHaveCount(4);
  await expect(pane.getByText(t.summary(4, 0))).toBeVisible();
  await shot(page, '1-pages-added');

  // An image from the card of 1r: nothing is asked about its rights, and the card says nothing of them.
  const card = (label: string) => grid.getByRole('article', { name: label, exact: true });
  await card('1r').getByRole('button', { name: t.card.addImage }).click();
  await uploadInDialog(page, '1r', await image(401));
  await expect(card('1r').locator('img')).toBeVisible({ timeout: 20_000 });
  await expect(card('1r')).not.toContainText(/CC BY|rights statement/i);
  await expect(pane.getByText(t.summary(4, 1))).toBeVisible();

  // A click on a card goes to that page; the facsimile there offers an image for it.
  await card('1v')
    .getByRole('button', { name: t.card.open('1v') })
    .click();
  await expect(page.getByRole('button', { name: w.pages.choose })).toHaveText('1v');
  await expect(card('1v')).toHaveAttribute('aria-current', 'true');
  await pane.getByRole('tab', { name: w.pane.facsimile }).click();
  await expect(pane.getByRole('tab', { name: w.pane.facsimile })).toHaveAttribute(
    'data-state',
    'active',
  );
  await expect(pane.getByText(w.facsimile.noImage('1v'))).toBeVisible();
  await shot(page, '2-facsimile-no-image');
  // The file chosen goes up at once, with no window.
  const chooser = page.waitForEvent('filechooser');
  await pane.getByRole('button', { name: w.facsimile.addImage }).click();
  await (await chooser).setFiles(await image(402));
  await expect(pane.getByRole('toolbar', { name: w.facsimile.tools })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // No credit line or statement under the image where the work is done.
  await expect(pane.locator('[data-image-credit]')).toHaveCount(0);
  await shot(page, '3-facsimile-image');

  // Back on the tab: 2r gets 2r's image, but on 2v by mistake; then it is moved.
  await pane.getByRole('tab', { name: w.pane.pages }).click();
  await expect(pane.getByText(t.summary(4, 2))).toBeVisible();
  await card('2v').getByRole('button', { name: t.card.addImage }).click();
  await uploadInDialog(page, '2v', await image(403));
  await expect(card('2v').locator('img')).toBeVisible({ timeout: 20_000 });
  expect(await widths()).toEqual([
    ['1r', 401],
    ['1v', 402],
    ['2r', null],
    ['2v', 403],
  ]);

  await card('2v')
    .getByRole('button', { name: t.card.menu('2v') })
    .click();
  await page.getByRole('menuitem', { name: t.menu.moveImage }).click();
  const move = page.getByRole('dialog', { name: t.moveImage.title('2v') });
  await move.getByLabel(t.moveImage.target).selectOption({ label: '2r' });
  await shot(page, '4-move-image');
  await move.getByRole('button', { name: t.moveImage.submit }).click();
  await expect(page.getByText(t.moveImage.moved('2v', '2r'))).toBeVisible();
  expect(await widths()).toEqual([
    ['1r', 401],
    ['1v', 402],
    ['2r', 403],
    ['2v', null],
  ]);

  // The whole run began a page too early: shift from 1r one page later. The last image needs no new page.
  await card('1r')
    .getByRole('button', { name: t.card.menu('1r') })
    .click();
  await page.getByRole('menuitem', { name: t.menu.shiftImages }).click();
  const shift = page.getByRole('dialog', { name: t.shiftImages.title('1r') });
  await expect(
    shift.getByRole('radio', { name: new RegExp(t.shiftImages.earlier) }),
  ).toBeDisabled();
  await shift.getByRole('radio', { name: new RegExp(t.shiftImages.later) }).check();
  await shot(page, '5-shift-images');
  await shift.getByRole('button', { name: t.shiftImages.submit }).click();
  await expect(page.getByText(t.shiftImages.shifted(3, null))).toBeVisible();
  expect(await widths()).toEqual([
    ['1r', null],
    ['1v', 401],
    ['2r', 402],
    ['2v', 403],
  ]);

  // Once more: now 2v has an image, so a page 3r is added for it.
  await card('1v')
    .getByRole('button', { name: t.card.menu('1v') })
    .click();
  await page.getByRole('menuitem', { name: t.menu.shiftImages }).click();
  const again = page.getByRole('dialog', { name: t.shiftImages.title('1v') });
  await again.getByRole('radio', { name: new RegExp(t.shiftImages.later) }).check();
  await expect(again.getByText(t.shiftImages.laterAdds('2v', '3r'))).toBeVisible();
  await again.getByRole('button', { name: t.shiftImages.submit }).click();
  await expect(page.getByText(t.shiftImages.shifted(3, '3r'))).toBeVisible();
  expect(await widths()).toEqual([
    ['1r', null],
    ['1v', null],
    ['2r', 401],
    ['2v', 402],
    ['3r', 403],
  ]);

  // And back by one: earlier from 2r.
  await card('2r')
    .getByRole('button', { name: t.card.menu('2r') })
    .click();
  await page.getByRole('menuitem', { name: t.menu.shiftImages }).click();
  const back = page.getByRole('dialog', { name: t.shiftImages.title('2r') });
  await expect(back.getByRole('radio', { name: new RegExp(t.shiftImages.earlier) })).toBeChecked();
  await back.getByRole('button', { name: t.shiftImages.submit }).click();
  await expect(page.getByText(t.shiftImages.shifted(3, null))).toBeVisible();
  expect(await widths()).toEqual([
    ['1r', null],
    ['1v', 401],
    ['2r', 402],
    ['2v', 403],
    ['3r', null],
  ]);
  await expect(grid.locator('img')).toHaveCount(3);
  await shot(page, '6-after-shifts');

  // The witness's own pages screen offers the same.
  await page.goto(`/witnesses/${witnessSlug}/pages`);
  // The menus work once the page has hydrated.
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('list', { name: t.gridLabel }).getByRole('listitem')).toHaveCount(5);
  await shot(page, '7-pages-screen');

  // The rights of the images: the witness's, set on its Edit page, which every image goes by.
  const screenCard = (label: string) =>
    page
      .getByRole('list', { name: t.gridLabel })
      .getByRole('article', { name: label, exact: true });
  const properties = async (label: string) => {
    await screenCard(label)
      .getByRole('button', { name: t.card.menu(label) })
      .click();
    await page.getByRole('menuitem', { name: t.menu.properties }).click();
    return page.getByRole('dialog', { name: t.properties.title(label) });
  };
  // Nothing set yet: an uploaded image goes by the installation's licence, which the first choice names.
  let props = await properties('2v');
  const statement = props.getByLabel(t.rights.statement);
  await expect(statement).toHaveValue('');
  await expect(statement.locator('option').first()).toHaveText(
    t.properties.inherited(t.properties.licence('CC BY-SA 4.0')),
  );
  await expect(props.getByText(t.properties.upload)).toBeVisible();
  await props.getByRole('button', { name: s.common.cancel }).click();

  await page.goto(`/witnesses/${witnessSlug}/edit`);
  await page.waitForLoadState('networkidle');
  const images = page.locator('form[action="?/images"]');
  await expect(images.getByLabel(r.witness.imageRights).locator('option').first()).toHaveText(
    r.witness.imageRightsNone('CC BY-SA 4.0'),
  );
  await images.getByLabel(r.witness.imageRights).selectOption({ label: 'In Copyright' });
  await images.getByLabel(r.witness.imageAttribution).fill('Bibliotheca Testiana');
  await images.getByRole('button', { name: r.witness.imagesSave }).click();
  await expect(page.getByText(r.witness.imagesSaved)).toBeVisible();

  await page.goto(`/witnesses/${witnessSlug}/pages`);
  await page.waitForLoadState('networkidle');
  // The cards say nothing of rights; the props names the witness's statement, and says such an image is not copied.
  await expect(screenCard('2v')).not.toContainText(/In Copyright|Bibliotheca Testiana/);
  props = await properties('2v');
  await expect(props.getByLabel(t.rights.statement).locator('option').first()).toHaveText(
    t.properties.inherited('In Copyright'),
  );
  await expect(props.getByText(t.rights.notCopyable)).toBeVisible();
  // One image's own statement, credit line and source.
  await props.getByLabel(t.rights.statement).selectOption({ label: 'CC BY 4.0' });
  await expect(props.getByText(t.rights.notCopyable)).toHaveCount(0);
  await props.getByLabel(t.rights.credit).fill('Photograph by the tester');
  await props.getByRole('button', { name: t.properties.submit }).click();
  await expect(page.getByText(t.properties.saved('2v'))).toBeVisible();
  await expect(screenCard('2v')).not.toContainText(/CC BY|Photograph/);
  props = await properties('2v');
  await expect(props.getByLabel(t.rights.statement)).toHaveValue(
    'https://creativecommons.org/licenses/by/4.0/',
  );
  await expect(props.getByLabel(t.rights.credit)).toHaveValue('Photograph by the tester');
  await shot(page, '8-page-rights');
});

/** Gives a zone to a page, as drawing one would, so that its image cannot be moved without a word on it. */
async function drawZone(slug: string, label: string) {
  const { db, pool } = createDatabase(DATABASE_URL);
  const [witness] = await db.select().from(witnesses).where(eq(witnesses.slug, slug));
  const [transcription] = await db
    .select()
    .from(transcriptions)
    .where(eq(transcriptions.witnessId, witness!.id));
  const [target] = await db
    .select()
    .from(pagesTable)
    .where(and(eq(pagesTable.witnessId, witness!.id), eq(pagesTable.label, label)));
  await db.insert(zones).values({
    id: newId(),
    transcriptionId: transcription!.id,
    pageId: target!.id,
    tokenIds: [],
    geometry: { rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } },
    feature: { kind: 'figure' },
  });
  await pool.end();
}

/** Drops image files from outside the page on an element, as a file manager would. */
async function dropFiles(
  page: Page,
  target: ReturnType<Page['locator']>,
  files: { name: string; mimeType: string; buffer: Buffer }[],
) {
  const transfer = await page.evaluateHandle(
    (list) => {
      const data = new DataTransfer();
      for (const f of list) {
        const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
        data.items.add(new File([bytes], f.name, { type: f.mimeType }));
      }
      return data;
    },
    files.map((f) => ({ name: f.name, mimeType: f.mimeType, base64: f.buffer.toString('base64') })),
  );
  await target.dispatchEvent('dragenter', { dataTransfer: transfer });
  await target.dispatchEvent('dragover', { dataTransfer: transfer });
  await target.dispatchEvent('drop', { dataTransfer: transfer });
}

test('images are added to the pages without one in bulk, dragged to other pages, and shown at the size set', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1500, height: 950 });
  bulkSlug = await startTranscript(page, bulkEmail, bulkName);

  const pane = page.getByRole('complementary', { name: w.pane.label });
  const grid = pane.getByRole('list', { name: t.gridLabel });
  const card = (label: string) => grid.getByRole('article', { name: label, exact: true });

  // Six pages, the first with an image already.
  await pane.getByRole('button', { name: t.panel.addPages }).click();
  await pane.getByLabel(t.add.labels).fill('1r-3v');
  await pane.getByRole('button', { name: t.add.submit(6) }).click();
  await expect(grid.getByRole('listitem')).toHaveCount(6);
  await card('1r').getByRole('button', { name: t.card.addImage }).click();
  await uploadInDialog(page, '1r', await image(400));
  await expect(card('1r').locator('img')).toBeVisible({ timeout: 20_000 });

  // Four files, chosen out of order: they find the pages without an image, in the order of their names.
  await pane.getByRole('button', { name: t.panel.addImages }).click();
  const add = pane.getByRole('region', { name: t.upload.title });
  await add
    .locator('input[type=file]')
    .setInputFiles([await image(414), await image(411), await image(413), await image(412)]);
  const items = add.getByRole('list', { name: t.upload.files }).getByRole('listitem');
  const expectGoing = async (places: string[]) => {
    await expect(items).toHaveCount(places.length);
    for (const [i, place] of places.entries()) {
      await expect(items.nth(i)).toContainText(`scan-${411 + i}.png`);
      await expect(items.nth(i)).toContainText(place);
    }
  };
  await expectGoing([
    t.upload.onPage('1v'),
    t.upload.onPage('2r'),
    t.upload.onPage('2v'),
    t.upload.onPage('3r'),
  ]);
  await shot(page, '9-add-images-to-pages');

  // From another page on, the files that are left over make new pages after the last, labelled after it.
  await add.getByLabel(t.upload.fromPage).selectOption({ label: '2v' });
  await expectGoing([
    t.upload.onPage('2v'),
    t.upload.onPage('3r'),
    t.upload.onPage('3v'),
    t.upload.newPage('4r'),
  ]);
  // Or all of them for new pages.
  await add.getByRole('radio', { name: t.upload.toNew }).check();
  await expectGoing([
    t.upload.newPage('4r'),
    t.upload.newPage('4v'),
    t.upload.newPage('5r'),
    t.upload.newPage('5v'),
  ]);
  await add.getByRole('radio', { name: t.upload.toPages }).check();
  await add.getByLabel(t.upload.fromPage).selectOption({ label: '1v' });
  await expectGoing([
    t.upload.onPage('1v'),
    t.upload.onPage('2r'),
    t.upload.onPage('2v'),
    t.upload.onPage('3r'),
  ]);
  await add.getByRole('button', { name: t.upload.submit(4) }).click();
  await expect(page.getByText(t.upload.summary(4, 0, 0))).toBeVisible({ timeout: 30_000 });
  await expect(items.nth(0)).toContainText(t.upload.doneOnPage('1v'));
  expect(await widths(bulkSlug)).toEqual([
    ['1r', 400],
    ['1v', 411],
    ['2r', 412],
    ['2v', 413],
    ['3r', 414],
    ['3v', null],
  ]);

  // Two more: one for the page still bare, and a new page after the last.
  await add.locator('input[type=file]').setInputFiles([await image(416), await image(415)]);
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText(t.upload.onPage('3v'));
  await expect(items.nth(1)).toContainText(t.upload.newPage('4r'));
  await add.getByRole('button', { name: t.upload.submit(2) }).click();
  await expect(page.getByText(t.upload.summary(1, 1, 0))).toBeVisible({ timeout: 30_000 });
  expect((await widths(bulkSlug)).slice(5)).toEqual([
    ['3v', 415],
    ['4r', 416],
  ]);

  // Several files dropped on a card open the list with them, to begin from that page.
  await pane.getByRole('button', { name: t.panel.addPages }).click();
  await pane.getByLabel(t.add.labels).fill('4v, 5r, 5v');
  await pane.getByRole('button', { name: t.add.submit(3) }).click();
  await expect(grid.getByRole('listitem')).toHaveCount(10);
  await dropFiles(page, card('5r'), [await image(418), await image(417)]);
  const dropped = pane
    .getByRole('region', { name: t.upload.title })
    .getByRole('list', { name: t.upload.files })
    .getByRole('listitem');
  await expect(dropped).toHaveCount(2);
  await expect(dropped.nth(0)).toContainText(t.upload.onPage('5r'));
  await expect(dropped.nth(1)).toContainText(t.upload.onPage('5v'));
  await pane.getByRole('button', { name: t.upload.submit(2) }).click();
  await expect(page.getByText(t.upload.summary(2, 0, 0))).toBeVisible({ timeout: 30_000 });
  expect((await widths(bulkSlug)).slice(6)).toEqual([
    ['4r', 416],
    ['4v', null],
    ['5r', 417],
    ['5v', 418],
  ]);
  await pane.getByRole('button', { name: t.panel.close }).click();

  // The size of the cards: the slider widens them, and the browser keeps it.
  const slider = pane.getByLabel(t.thumbnailSize);
  const widthOf = async () => (await card('1v').boundingBox())!.width;
  const usual = await widthOf();
  await slider.focus();
  await slider.press('End');
  await expect(slider).toHaveValue('384');
  await expect.poll(widthOf).toBeGreaterThan(usual);
  await slider.press('Home');
  await expect(slider).toHaveValue('96');
  await expect.poll(widthOf).toBeLessThan(usual);
  await shot(page, '12-narrow-cards');
  // Left narrow, so that the cards to drag between are all in view.

  // An image dragged from one card to another goes there; where the page has one, the two change places.
  await card('1r').locator('img').dragTo(card('2v'));
  await expect(page.getByText(t.moveImage.swapped('1r', '2v'))).toBeVisible();
  expect((await widths(bulkSlug)).slice(0, 4)).toEqual([
    ['1r', 413],
    ['1v', 411],
    ['2r', 412],
    ['2v', 400],
  ]);
  await card('1r').locator('img').dragTo(card('4v'));
  await expect(page.getByText(t.moveImage.moved('1r', '4v'))).toBeVisible();
  expect(await widths(bulkSlug)).toEqual([
    ['1r', null],
    ['1v', 411],
    ['2r', 412],
    ['2v', 400],
    ['3r', 414],
    ['3v', 415],
    ['4r', 416],
    ['4v', 413],
    ['5r', 417],
    ['5v', 418],
  ]);
  await shot(page, '10-after-dragging');

  // Where zones are drawn on either page, the window opens filled in, and nothing is moved before it is confirmed.
  await drawZone(bulkSlug, '3v');
  // The list is read again by a change, so that the page's zone is known.
  await card('2r').locator('img').dragTo(card('1r'));
  await expect(page.getByText(t.moveImage.moved('2r', '1r'))).toBeVisible();
  await card('1v').locator('img').dragTo(card('3v'));
  const dialog = page.getByRole('dialog', { name: t.moveImage.title('1v') });
  await expect(dialog.getByLabel(t.moveImage.target).locator('option:checked')).toHaveText(
    t.moveImage.withImage('3v'),
  );
  await expect(dialog.getByText(t.moveImage.zones(1, '3v'))).toBeVisible();
  await shot(page, '11-drag-to-a-page-with-zones');
  expect((await widths(bulkSlug)).slice(0, 2)).toEqual([
    ['1r', 412],
    ['1v', 411],
  ]);
  await dialog.getByRole('button', { name: t.moveImage.submit }).click();
  await expect(page.getByText(t.moveImage.swapped('1v', '3v'))).toBeVisible();
  expect((await widths(bulkSlug)).slice(1, 6)).toEqual([
    ['1v', 415],
    ['2r', null],
    ['2v', 400],
    ['3r', 414],
    ['3v', 411],
  ]);

  await slider.press('End');
  await expect(slider).toHaveValue('384');

  // On the witness's own pages screen, which has the slider too, the size is where it was left, also after a reload.
  await page.goto(`/witnesses/${bulkSlug}/pages`);
  await page.waitForLoadState('networkidle');
  const screenSlider = page.getByLabel(t.thumbnailSize);
  await expect(screenSlider).toHaveValue('384');
  const screenCard = page
    .getByRole('list', { name: t.gridLabel })
    .getByRole('article', { name: '1v', exact: true });
  await expect
    .poll(async () => (await screenCard.boundingBox())!.width)
    .toBeGreaterThanOrEqual(384);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(screenSlider).toHaveValue('384');
  await expect
    .poll(async () => (await screenCard.boundingBox())!.width)
    .toBeGreaterThanOrEqual(384);
  await shot(page, '13-pages-screen-wide-cards');
});
