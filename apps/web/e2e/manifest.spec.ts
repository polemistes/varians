/**
 * The import of a part of a IIIF manifest on the Pages screen: the lists From
 * and To, the two ends of the part as thumbnails, the button that counts, and
 * what is sent; and Go to Page, which brings a card into view. No library is
 * asked: the server refuses an address on this machine, so its answers to the
 * preview and to the import are given here, from a manifest like that of
 * Palatinus gr. 67. What the server does with the part is tested in
 * src/lib/server/pages.test.ts. Screenshots go to SHOTS_DIR (or E2E_SHOTS)
 * when one is set.
 */
import { expect, test, type Page } from '@playwright/test';
import { newId } from '@varians/core';
import { createDatabase, pages, users, witnesses } from '@varians/db';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { readRange } from '../src/lib/components/pages/manifest';
import type { ManifestPreviewView } from '../src/lib/components/pages/types';
import { s } from '../src/lib/strings/en';
import { pageStrings as t } from '../src/lib/strings/pages';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `manifest-${stamp}@example.org`;
const password = 'a long enough password';
const witnessName = `Codex Palatinus ${stamp}`;
const manifestUrl = 'https://iiif.example.org/ms/manifest.json';
const shots = process.env.SHOTS_DIR ?? process.env.E2E_SHOTS;

/** The cover, two flyleaves numbered from 1r, and 234 folios numbered from 1r again. */
const labels = ['piatto.anteriore', '1r', '1v'];
for (let n = 1; n <= 234; n++) labels.push(`${n}r`, `${n}v`);

const preview: ManifestPreviewView = {
  url: manifestUrl,
  label: 'Pal.gr.67',
  canvases: labels.map((label, i) => ({
    label,
    thumbnail: `https://iiif.example.org/${i}/full/240,/0/default.jpg`,
    image: true,
    here: false,
  })),
  bare: [],
  rights: { rights: null, label: null, unlisted: null, attribution: null, ownStatements: 0 },
  warnings: [],
};

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
}

/** An action's answer as SvelteKit sends it: the values in one list, each referring to its members by their places. */
function answer(data: unknown): string {
  const list: unknown[] = [];
  const add = (value: unknown): number => {
    const at = list.push(null) - 1;
    if (Array.isArray(value)) list[at] = value.map(add);
    else if (value && typeof value === 'object')
      list[at] = Object.fromEntries(Object.entries(value).map(([key, v]) => [key, add(v)]));
    else list[at] = value;
    return at;
  };
  add(data);
  return JSON.stringify({ type: 'success', status: 200, data: JSON.stringify(list) });
}

test.afterAll(async () => {
  const { db, pool } = createDatabase(DATABASE_URL);
  await db.delete(witnesses).where(eq(witnesses.name, witnessName));
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

test('a part of a manifest is imported, and a page is gone to by its label', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 950 });
  const picture = await sharp({
    create: { width: 240, height: 320, channels: 3, background: { r: 230, g: 220, b: 190 } },
  })
    .jpeg()
    .toBuffer();
  await page.route('https://iiif.example.org/**', (route) =>
    route.fulfill({ contentType: 'image/jpeg', body: picture }),
  );

  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Manifest Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));
  await page.goto('/witnesses/new');
  await page.waitForLoadState('networkidle');
  await page.locator('input[name=name]').fill(witnessName);
  await page.locator('input[name=siglum]').fill('Vp2');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForURL(
    (url) => /^\/witnesses\/[^/]+$/.test(url.pathname) && url.pathname !== '/witnesses/new',
  );
  await page.goto(`${new URL(page.url()).pathname}/pages`);
  await page.waitForLoadState('networkidle');

  // The preview: the lists stand on the first canvas and the last, and the whole is proposed.
  await page.route(/\/pages\?\/preview$/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: answer({ action: 'preview', ok: true, preview }),
    }),
  );
  await page.getByRole('button', { name: t.manifest.open }).click();
  const dialog = page.getByRole('dialog', { name: t.manifest.title });
  await dialog.getByLabel(t.manifest.url).fill(manifestUrl);
  await dialog.getByRole('button', { name: t.manifest.preview }).click();
  const from = dialog.getByLabel(t.manifest.from, { exact: true });
  const to = dialog.getByLabel(t.manifest.to, { exact: true });
  await expect(from.locator('option')).toHaveCount(labels.length);
  await expect(from.locator('option:checked')).toHaveText('piatto.anteriore');
  await expect(to.locator('option:checked')).toHaveText('234v');
  const importButton = (n: number) =>
    dialog.getByRole('button', { name: t.manifest.import(n), exact: true });
  await expect(importButton(labels.length)).toBeEnabled();
  const canvases = dialog.getByRole('list', { name: t.manifest.canvases }).getByRole('listitem');
  await expect(canvases).toHaveText([
    ...labels.slice(0, 6),
    ...['232r', '232v', '233r', '233v', '234r', '234v'],
  ]);

  // Typing a label in a list finds it; the thumbnails and the button follow.
  await from.focus();
  await page.keyboard.type('211r');
  await expect(from.locator('option:checked')).toHaveText('211r');
  await expect(canvases.first()).toHaveText('211r');
  await expect(importButton(48)).toBeEnabled();
  await expect(dialog.getByText(t.manifest.summary(48, 48))).toBeVisible();
  await expect(canvases).toHaveText([
    ...['211r', '211v', '212r', '212v', '213r', '213v'],
    ...['232r', '232v', '233r', '233v', '234r', '234v'],
  ]);
  await shot(page, 'manifest-part');

  // The last before the first is said, and nothing can be imported.
  await to.selectOption({ label: '210v' });
  await expect(dialog.getByText(t.manifest.backwards)).toBeVisible();
  await expect(importButton(0)).toBeDisabled();
  await shot(page, 'manifest-backwards');
  await to.selectOption({ label: '234v' });
  await expect(dialog.getByText(t.manifest.backwards)).toHaveCount(0);

  // The import sends the place of the first canvas and the labels seen, and the pages are there.
  let sent: ReturnType<typeof readRange> = null;
  await page.route(/\/pages\?\/import$/, async (route) => {
    sent = readRange(new URLSearchParams(route.request().postData() ?? ''));
    const { db, pool } = createDatabase(DATABASE_URL);
    const [witness] = await db.select().from(witnesses).where(eq(witnesses.name, witnessName));
    await db.insert(pages).values(
      labels.slice(-48).map((label, i) => ({
        id: newId(),
        witnessId: witness!.id,
        label,
        position: i + 1,
        imageKind: 'iiif' as const,
        imageIiif: `https://iiif.example.org/${labels.length - 48 + i}`,
      })),
    );
    await pool.end();
    const message = t.manifest.imported({
      added: 48,
      attached: 0,
      skipped: 0,
      removed: 0,
      kept: 0,
    });
    await route.fulfill({
      contentType: 'application/json',
      body: answer({ action: 'import', ok: true, message }),
    });
  });
  await importButton(48).click();
  await expect(dialog).toHaveCount(0);
  expect(sent).toEqual({ from: labels.indexOf('211r'), labels: labels.slice(-48) });
  const grid = page.getByRole('list', { name: t.gridLabel });
  await expect(grid.getByRole('listitem')).toHaveCount(48);

  // Go to Page brings the card into view and marks it, and stands on the page while its card is in view.
  const goTo = page.getByLabel(t.goToPage);
  const card = grid.getByRole('article', { name: '230r', exact: true });
  await expect(goTo).toHaveValue('');
  await expect(card).not.toBeInViewport();
  await goTo.focus();
  await page.keyboard.type('230r');
  await expect(card).toBeInViewport({ ratio: 0.9 });
  await expect(card).toHaveAttribute('aria-current', 'true');
  await expect(goTo).toBeInViewport();
  await expect(goTo.locator('option:checked')).toHaveText('230r');
  await shot(page, 'go-to-page');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(goTo).toHaveValue('');
  // So that the same page can be gone to again.
  await goTo.selectOption({ label: '230r' });
  await expect(card).toBeInViewport({ ratio: 0.9 });
});
