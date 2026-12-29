/**
 * The records a browser spec of the workbench works on: a user, a work in
 * verse, a witness with two hands and with pages whose images come from a
 * library that is not there, transcripts of it, and an edition of the work
 * that names one of them. Each spec makes its own and takes them away again.
 */
import { expect, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import {
  SCHEME_PRESETS,
  fromText,
  newId,
  segmentRuns,
  type Item,
  type Stream,
  type Token,
} from '@varians/core';
import {
  createDatabase,
  editionSigla,
  editions,
  pages as pagesTable,
  referenceSchemes,
  transcriptions,
  users,
  witnesses,
  works,
} from '@varians/db';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { replaceContent } from '../src/lib/server/documents/service.ts';
import { DEFAULT_CONVENTIONS } from '../src/lib/server/seed/sample.ts';
import { resolveLabels, schemeOfWork } from '../src/lib/server/segments.ts';
import { s } from '../src/lib/strings/en';
import { workbench as w } from '../src/lib/strings/workbench';

const DATABASE_URL = 'postgres://varians@127.0.0.1:54329/varians_test';
const PASSWORD = 'a long enough password';

type Cookies = Parameters<ReturnType<Page['context']>['addCookies']>[0];

/**
 * The text of the pages by their labels, that of Staging under `''`, line by
 * line; a line may name the segment that begins with it, and a word after `°`
 * is unassigned.
 */
export type Paged = Record<string, (string | [label: string, words: string])[]>;

export class Records {
  readonly stamp = Date.now().toString(36);
  readonly workTitle: string;
  readonly witnessName: string;
  readonly witnessId = newId();
  readonly workId = newId();
  readonly pageIds: Record<string, string> = {};
  private readonly segmentIds = new Map<string, string>();
  private readonly email: string;
  private cookies: Cookies = [];
  private userId = '';

  constructor(
    private readonly name: string,
    private readonly labels: string[],
  ) {
    this.email = `${name}-${this.stamp}@example.org`;
    this.workTitle = `Lysistrata ${name} ${this.stamp}`;
    this.witnessName = `Codex ${name} ${this.stamp}`;
  }

  get slug(): string {
    return `${this.name}-${this.stamp}`;
  }

  /** The user registers, and has a work and a witness with its pages. */
  async make(browser: Browser): Promise<void> {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto('/register');
    await page.getByLabel(s.auth.name).fill('Workbench Tester');
    await page.getByLabel(s.auth.email).fill(this.email);
    await page.getByLabel(s.auth.password, { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: s.auth.registerAction }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/register'));
    this.cookies = await context.cookies();
    await context.close();

    const { db, pool } = createDatabase(DATABASE_URL);
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, this.email));
    const createdBy = (this.userId = user!.id);
    const [scheme] = await db
      .insert(referenceSchemes)
      .values({
        id: newId(),
        name: `Verse ${this.slug}`,
        levels: SCHEME_PRESETS.find((p) => p.scheme.levels.length === 1)!.scheme.levels,
        createdBy,
      })
      .returning();
    await db.insert(works).values({
      id: this.workId,
      slug: this.slug,
      title: this.workTitle,
      schemeId: scheme!.id,
      createdBy,
    });
    await db.insert(witnesses).values({
      id: this.witnessId,
      slug: this.slug,
      siglum: 'R',
      name: this.witnessName,
      hands: [
        { id: 'hand-1', label: 'm1', description: null, main: true },
        { id: 'hand-2', label: 'm2', description: null, main: false },
      ],
      createdBy,
    });
    for (const [k, label] of this.labels.entries()) {
      this.pageIds[label] = newId();
      await db.insert(pagesTable).values({
        id: this.pageIds[label],
        witnessId: this.witnessId,
        label,
        position: k + 1,
        imageKind: 'iiif',
        imageIiif: `https://iiif.example.org/${label}`,
        imageWidth: 900,
        imageHeight: 1260,
      });
    }
    await pool.end();
  }

  async remove(): Promise<void> {
    const { db, pool } = createDatabase(DATABASE_URL);
    await db.delete(editions).where(eq(editions.workId, this.workId));
    await db.delete(transcriptions).where(eq(transcriptions.witnessId, this.witnessId));
    await db.delete(witnesses).where(eq(witnesses.id, this.witnessId));
    await db.delete(works).where(eq(works.id, this.workId));
    if (this.userId)
      await db.delete(referenceSchemes).where(eq(referenceSchemes.createdBy, this.userId));
    await db.delete(users).where(eq(users.email, this.email));
    await pool.end();
  }

  /** A page of the browser, logged in, with one picture for every page of the library. */
  async enter(page: Page): Promise<void> {
    await page.context().addCookies(this.cookies);
    await page.setViewportSize({ width: 1440, height: 900 });
    const lines = Array.from({ length: 30 }, (_, i) => {
      const y = 140 + i * 34;
      return `<text x="130" y="${y}" font-size="26">στίχος ${i + 1} χαῖρʼ ὦ Λυσιστράτη</text>`;
    });
    const picture = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1260"><rect width="100%" height="100%" fill="#e9dcbd"/>${lines.join('')}</svg>`,
      ),
    )
      .jpeg()
      .toBuffer();
    await page.route('https://iiif.example.org/**', async (route) => {
      const url = new URL(route.request().url());
      const headers = { 'access-control-allow-origin': '*' };
      if (url.pathname.endsWith('/info.json'))
        return route.fulfill({
          headers,
          json: {
            '@context': 'http://iiif.io/api/image/2/context.json',
            '@id': `https://iiif.example.org/${url.pathname.split('/')[1]!}`,
            protocol: 'http://iiif.io/api/image',
            width: 900,
            height: 1260,
            sizes: [{ width: 900, height: 1260 }],
            profile: ['http://iiif.io/api/image/2/level0.json'],
          },
        });
      return route.fulfill({ headers, contentType: 'image/jpeg', body: picture });
    });
  }

  private async segment(label: string): Promise<string> {
    if (!this.segmentIds.has(label)) {
      const { db, pool } = createDatabase(DATABASE_URL);
      const found = await resolveLabels(db, await schemeOfWork(db, this.workId), [label]);
      await pool.end();
      this.segmentIds.set(label, found.get(label)!.id);
    }
    return this.segmentIds.get(label)!;
  }

  async stream(text: Paged): Promise<Stream> {
    const items: Item[] = [];
    for (const [label, lines] of Object.entries(text)) {
      if (label)
        items.push({ kind: 'break', id: newId(), type: 'page', pageId: this.pageIds[label]! });
      for (const [k, line] of lines.entries()) {
        if (k > 0) items.push({ kind: 'break', id: newId(), type: 'line' });
        const [segment, words] = typeof line === 'string' ? [null, line] : line;
        const made = fromText(words, { lang: 'grc' }).items;
        for (const item of made)
          if (item.kind === 'token' && item.form.startsWith('°'))
            Object.assign(item, { form: item.form.slice(1), unassigned: true });
        const first = made[0];
        if (segment && first && first.kind !== 'break')
          first.segment = { segmentId: await this.segment(segment) };
        items.push(...made);
      }
    }
    return { items };
  }

  /** A transcript of the witness with this text. */
  async transcript(name: string, text: Paged, keepsWrittenForm = false): Promise<string> {
    const content = await this.stream(text);
    const { db, pool } = createDatabase(DATABASE_URL);
    const id = newId();
    await db.insert(transcriptions).values({
      id,
      witnessId: this.witnessId,
      ownerId: this.userId,
      name,
      keepsWrittenForm,
    });
    await replaceContent(db, 'transcription', id, this.userId, 0, content, 'seed');
    await pool.end();
    return id;
  }

  /** An edition of the work with a text of its own, and the transcript behind the siglum R. */
  async edition(transcriptionId: string, text: Paged): Promise<string> {
    const content = await this.stream(text);
    const slug = `${this.slug}-${newId().slice(-6).toLowerCase()}`;
    const { db, pool } = createDatabase(DATABASE_URL);
    const id = newId();
    await db.insert(editions).values({
      id,
      slug,
      title: `Edition ${slug}`,
      workId: this.workId,
      ownerId: this.userId,
      conventions: { ...DEFAULT_CONVENTIONS, lineation: 'verse' },
    });
    await replaceContent(db, 'edition', id, this.userId, 0, content, 'seed');
    await db.insert(editionSigla).values({
      editionId: id,
      witnessId: this.witnessId,
      transcriptionId,
      siglum: 'R',
      position: 0,
    });
    await pool.end();
    return slug;
  }

  /** The words of a transcript as stored, with their forms and features. */
  async tokens(id: string): Promise<Token[]> {
    const { db, pool } = createDatabase(DATABASE_URL);
    const [row] = await db
      .select({ content: transcriptions.content })
      .from(transcriptions)
      .where(eq(transcriptions.id, id));
    await pool.end();
    return row!.content.items.filter((item) => item.kind === 'token');
  }

  /** The words of a transcript as stored, run by run: the segment's label, unassigned words in brackets. */
  async stored(id: string): Promise<string[]> {
    const { db, pool } = createDatabase(DATABASE_URL);
    const [row] = await db
      .select({ content: transcriptions.content })
      .from(transcriptions)
      .where(eq(transcriptions.id, id));
    await pool.end();
    const { items } = row!.content;
    const labels = new Map([...this.segmentIds].map(([label, segment]) => [segment, label]));
    return segmentRuns(row!.content).map((run) => {
      const words = items
        .slice(run.from, run.to)
        .flatMap((item) =>
          item.kind === 'token' ? [item.unassigned ? `[${item.form}]` : item.form] : [],
        );
      return `${run.segmentId ? labels.get(run.segmentId) : '-'}: ${words.join(' ')}`;
    });
  }
}

export async function openTranscript(page: Page, id: string): Promise<void> {
  await page.goto(`/transcriptions/${id}`);
  await page.waitForSelector('.cm-content');
  await page.waitForLoadState('networkidle');
}

export async function saved(page: Page): Promise<void> {
  await expect(page.getByRole('status').filter({ hasText: /^Saved/ })).toBeVisible({
    timeout: 15_000,
  });
}

/** A picture of the window, where SHOTS_DIR names a folder for them. */
export async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.SHOTS_DIR;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  // Windows and menus fade in and out.
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${folder}/${name}.png` });
}

/** A line of the text shown, from 0. */
export const line = (page: Page, n: number) => page.locator('.cm-content .cm-line').nth(n);

/** A word of the text shown, by what it reads. */
export const word = (page: Page, form: string) =>
  page.locator('.cm-content .cm-token').getByText(form, { exact: true }).first();

/** The row of commands over a selection in the workbench. */
export const selectionRow = (page: Page) => page.getByRole('toolbar', { name: w.toolbar.label });
