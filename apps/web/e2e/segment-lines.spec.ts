/**
 * Segment… on a selection of several lines gives each line a segment at its
 * first word, the labels counting on from the one given; the window stays
 * on the screen when the first selected line has scrolled out of view.
 */
import { expect, test, type Page } from '@playwright/test';
import { fromText, newId, type Item } from '@varians/core';
import {
  createDatabase,
  segments,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
} from '@varians/db';
import { eq } from 'drizzle-orm';
import { s } from '../src/lib/strings/en';
import { registry as reg } from '../src/lib/strings/registry';
import { workbench as w } from '../src/lib/strings/workbench';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const stamp = Date.now().toString(36);
const email = `segment-lines-${stamp}@example.org`;
const password = 'a long enough password';
const workTitle = `Carmen numerandum ${stamp}`;
const transcriptName = `Liber numerandus ${stamp}`;
let witnessSlug = '';

test.afterAll(async () => {
  const { db, pool } = createDatabase(DATABASE_URL);
  if (witnessSlug) {
    const [witness] = await db.select().from(witnesses).where(eq(witnesses.slug, witnessSlug));
    if (witness) {
      await db.delete(transcriptions).where(eq(transcriptions.witnessId, witness.id));
      await db.delete(witnesses).where(eq(witnesses.id, witness.id));
    }
  }
  await db.delete(works).where(eq(works.title, workTitle));
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (user) await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, user.id));
  await db.delete(users).where(eq(users.email, email));
  await pool.end();
});

async function saved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: /^Saved/ })).toBeVisible({
    timeout: 15_000,
  });
}

test('Segment… numbers every selected line, and its window stays on the screen', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1500, height: 950 });

  await page.goto('/register');
  await page.getByLabel(s.auth.name).fill('Segment Tester');
  await page.getByLabel(s.auth.email).fill(email);
  await page.getByLabel(s.auth.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: s.auth.registerAction }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/register'));

  await page.goto('/works/new');
  await page.waitForLoadState('networkidle');
  await page.locator('input[name=title]').fill(workTitle);
  await page.locator('input[name=author]').fill('Vergilius');
  await page.getByRole('button', { name: reg.work.create, exact: true }).click();
  await page.waitForURL(
    (url) => /^\/works\/[^/]+$/.test(url.pathname) && url.pathname !== '/works/new',
  );
  const workPath = new URL(page.url()).pathname;

  await page.goto('/witnesses/new');
  await page.waitForLoadState('networkidle');
  await page.locator('input[name=name]').fill(`Codex Numerandus ${stamp}`);
  await page.locator('input[name=siglum]').fill('E');
  await page.getByRole('button', { name: reg.witness.create, exact: true }).click();
  await page.waitForURL(
    (url) => /^\/witnesses\/[^/]+$/.test(url.pathname) && url.pathname !== '/witnesses/new',
  );
  witnessSlug = new URL(page.url()).pathname.split('/').pop()!;
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: reg.witness.newTranscription }).first().click();
  const create = page.getByRole('dialog');
  await create.locator('input[name=name]').fill(transcriptName);
  await create.getByRole('button', { name: reg.transcription.create, exact: true }).click();
  await page.waitForURL(/\/transcriptions\/[^/]+$/);
  const transcriptPath = new URL(page.url()).pathname;
  const transcriptionId = transcriptPath.split('/').pop()!;

  const items: Item[] = [];
  for (let n = 1; n <= 60; n++) {
    if (n > 1) items.push({ kind: 'break', id: newId(), type: 'line' });
    items.push(...fromText(`versus numero ${n} arma virumque cano`, { lang: 'la' }).items);
  }
  const saving = await page.request.post(`/api/documents/transcription/${transcriptionId}/ops`, {
    data: { fromVersion: 0, ops: [{ t: 'insert', after: null, items }] },
  });
  expect(saving.ok(), await saving.text()).toBe(true);
  await page.goto(transcriptPath);
  await page.waitForSelector('.cm-content');
  await page.waitForLoadState('networkidle');
  // Thirty-one lines selected from the second, whose first words have scrolled out of view.
  const second = page.locator('.cm-content .cm-line', { hasText: 'numero 2 ' }).first();
  await second.click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 30; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+End');
  await expect(second).not.toBeInViewport();
  await page.getByRole('button', { name: w.toolbar.segment, exact: true }).click();
  const form = page.getByRole('form', { name: w.segment.title });
  await expect(form).toBeVisible();
  await expect(form).toBeInViewport({ ratio: 1 });
  const text = await page.locator('.cm-scroller').boundingBox();
  expect((await form.boundingBox())!.y).toBeGreaterThanOrEqual(text!.y);
  await expect(form.getByText(w.segment.linesHintStart(31))).toBeVisible();

  await form
    .getByLabel(w.workField.label, { exact: true })
    .selectOption({ label: w.workField.option(workTitle, 'Vergilius') });
  await form.getByLabel(w.segment.label, { exact: true }).fill('1.2');
  await expect(form.getByText(w.segment.linesHint(31, '1.2', '1.32'))).toBeVisible();
  await form.getByRole('button', { name: w.segment.set, exact: true }).click();
  await expect(form).toHaveCount(0);
  await saved(page);

  // Each selected line begins its segment at its first word, and the lines around them none.
  const { db, pool } = createDatabase(DATABASE_URL);
  const [row] = await db
    .select({ content: transcriptions.content })
    .from(transcriptions)
    .where(eq(transcriptions.id, transcriptionId));
  const labels = new Map(
    (await db.select({ id: segments.id, label: segments.label }).from(segments)).map(
      (s) => [s.id, s.label] as const,
    ),
  );
  await pool.end();
  const starts = (row!.content as { items: Item[] }).items.flatMap((item) =>
    item.kind === 'token' && item.segment?.segmentId
      ? [`${item.form} ${labels.get(item.segment.segmentId)}`]
      : [],
  );
  expect(starts).toEqual(Array.from({ length: 31 }, (_, i) => `versus 1.${i + 2}`));
});
