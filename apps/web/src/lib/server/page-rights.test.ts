/**
 * The form actions that take rights of images: uploads, which ask for
 * none, the properties of an image, and the rights of a witness's images,
 * each for the maintainers of the witness only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import type pg from 'pg';
import { licenceInfo, newId } from '@varians/core';
import {
  createDatabase,
  eq,
  pages,
  transcriptions,
  users,
  witnesses,
  type Database,
} from '@varians/db';
import type { CurrentUser } from '$lib/types';
import { pageStrings } from '$lib/strings/pages';
import { actions as editActions } from '../../routes/(app)/witnesses/[slug]/edit/+page.server';
import { actions as pageActions } from '../../routes/(app)/witnesses/[slug]/pages/+page.server';
import { GET as zonesOfPage } from '../../routes/api/transcriptions/[id]/zones/+server';
import { removePageFiles, storageDir } from './images/storage';
import { addPages, attachUpload, pagesOfWitness } from './pages';
import { dataLicence } from './settings';

const url = process.env.DATABASE_URL_TEST ?? 'postgres://varians@127.0.0.1:54329/varians_test';
const CC_BY = 'https://creativecommons.org/licenses/by/4.0/';
const IN_COPYRIGHT = 'http://rightsstatements.org/vocab/InC/1.0/';

let db: Database;
let pool: pg.Pool;
let root: string;
const ids = { owner: newId(), stranger: newId(), witness: newId(), other: newId() };
const slug = `w-${ids.witness}`;

const person = (id: string, name: string): CurrentUser => ({
  id,
  email: `${id}@test`,
  name,
  role: 'member',
  preferences: {} as CurrentUser['preferences'],
});
const owner = person(ids.owner, 'Owner');
const stranger = person(ids.stranger, 'Stranger');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Action = (event: any) => unknown;

/** Runs a form action as `user` with these fields, as SvelteKit would. */
function run(
  action: Action | undefined,
  user: CurrentUser | null,
  fields: Record<string, string | Blob>,
  witnessSlug = slug,
) {
  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  const request = new Request('http://localhost/action', { method: 'POST', body });
  return Promise.resolve(
    action!({ request, locals: { db, user }, params: { slug: witnessSlug } }),
  ) as Promise<{
    status?: number;
    data?: Record<string, unknown>;
    ok?: boolean;
    message?: string;
  }>;
}

async function image(): Promise<Blob> {
  const png = await sharp({
    create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 190, b: 170 } },
  })
    .png()
    .toBuffer();
  return new File([new Uint8Array(png)], 'f1r.png', { type: 'image/png' });
}

beforeAll(async () => {
  ({ db, pool } = createDatabase(url));
  // The actions store files where the server does; the test removes its own afterwards.
  root = storageDir();
  await db.insert(users).values([
    { id: ids.owner, email: owner.email, name: owner.name, passwordHash: 'x' },
    { id: ids.stranger, email: stranger.email, name: stranger.name, passwordHash: 'x' },
  ]);
  await db.insert(witnesses).values([
    { id: ids.witness, slug, siglum: 'R', name: 'Rights witness', createdBy: ids.owner },
    { id: ids.other, slug: `w-${ids.other}`, siglum: 'S', name: 'Other', createdBy: ids.owner },
  ]);
});

afterAll(async () => {
  for (const witness of [ids.witness, ids.other]) {
    for (const page of await pagesOfWitness(db, witness)) await removePageFiles(page.id, root);
  }
  await db.delete(witnesses).where(eq(witnesses.id, ids.witness));
  await db.delete(witnesses).where(eq(witnesses.id, ids.other));
  await db.delete(users).where(eq(users.id, ids.owner));
  await db.delete(users).where(eq(users.id, ids.stranger));
  await pool.end();
});

describe('uploads', () => {
  it('make new pages from images without asking for rights, and refuse only a statement not listed', async () => {
    const unlisted = await run(pageActions.upload, owner, {
      file: await image(),
      label: 'f1r',
      rights: 'https://example.org/licence',
    });
    expect(unlisted).toMatchObject({ status: 400, data: { error: pageStrings.rights.notListed } });
    expect(await pagesOfWitness(db, ids.witness)).toHaveLength(0);

    const added = await run(pageActions.upload, owner, { file: await image(), label: 'f1r' });
    expect(added).toMatchObject({ ok: true, labels: ['f1r'] });
    const [page] = await pagesOfWitness(db, ids.witness);
    expect(page).toMatchObject({
      label: 'f1r',
      imageKind: 'upload',
      rights: null,
      attribution: null,
      imageSource: null,
    });
  });

  it('give a page an image without asking for rights', async () => {
    const [page] = await addPages(db, ids.witness, ['f1v']);
    const accepted = await run(pageActions.replaceImage, owner, {
      pageId: page!.id,
      file: await image(),
    });
    expect(accepted).toMatchObject({ ok: true });
    const [row] = await db.select().from(pages).where(eq(pages.id, page!.id));
    expect(row).toMatchObject({ imageKind: 'upload', rights: null, attribution: null });
  });

  it('lets no one but the maintainers upload', async () => {
    await expect(
      run(pageActions.upload, stranger, { file: await image(), label: 'x' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      run(pageActions.upload, null, { file: await image(), label: 'x' }),
    ).rejects.toMatchObject({ status: 303 });
  });
});

describe('the properties of an image', () => {
  it('changes its own rights for the maintainers, clears them, and refuses everyone else', async () => {
    const [page] = await addPages(db, ids.witness, ['f2r']);
    await attachUpload(
      db,
      page!.id,
      new Uint8Array(await (await image()).arrayBuffer()),
      { rights: CC_BY },
      root,
    );
    const fields = {
      pageId: page!.id,
      rights: IN_COPYRIGHT,
      attribution: 'Holder',
      imageSource: 'https://example.org/f2r',
    };

    await expect(run(pageActions.imageProperties, stranger, fields)).rejects.toMatchObject({
      status: 403,
    });
    await expect(run(pageActions.imageProperties, null, fields)).rejects.toMatchObject({
      status: 303,
    });
    let [row] = await db.select().from(pages).where(eq(pages.id, page!.id));
    expect(row).toMatchObject({ rights: CC_BY, attribution: null });

    const unlisted = await run(pageActions.imageProperties, owner, {
      ...fields,
      rights: 'https://example.org/licence',
    });
    expect(unlisted).toMatchObject({
      status: 400,
      data: { errors: { rights: [pageStrings.rights.notListed] } },
    });
    const badSource = await run(pageActions.imageProperties, owner, {
      ...fields,
      imageSource: 'not an address',
    });
    expect(badSource).toMatchObject({
      status: 400,
      data: { errors: { imageSource: [pageStrings.rights.sourceInvalid] } },
    });

    const saved = await run(pageActions.imageProperties, owner, fields);
    expect(saved).toMatchObject({ ok: true, message: pageStrings.properties.saved('f2r') });
    [row] = await db.select().from(pages).where(eq(pages.id, page!.id));
    expect(row).toMatchObject({
      rights: IN_COPYRIGHT,
      attribution: 'Holder',
      imageSource: 'https://example.org/f2r',
    });

    // No statement: the image goes by its witness's again.
    const cleared = await run(pageActions.imageProperties, owner, {
      pageId: page!.id,
      rights: '',
      attribution: '',
      imageSource: 'https://example.org/f2r',
    });
    expect(cleared).toMatchObject({ ok: true });
    [row] = await db.select().from(pages).where(eq(pages.id, page!.id));
    expect(row).toMatchObject({
      rights: null,
      attribution: null,
      imageSource: 'https://example.org/f2r',
    });
  });

  it('refuses a page without an image, and a page of another witness', async () => {
    const [bare] = await addPages(db, ids.witness, ['f3r']);
    const [elsewhere] = await addPages(db, ids.other, ['f1r']);
    expect(
      await run(pageActions.imageProperties, owner, { pageId: bare!.id, rights: CC_BY }),
    ).toMatchObject({ status: 400 });
    expect(
      await run(pageActions.imageProperties, owner, { pageId: elsewhere!.id, rights: CC_BY }),
    ).toMatchObject({ status: 404 });
  });
});

describe("the rights of a witness's images", () => {
  it('stores them for the maintainers, and writes nothing onto the images', async () => {
    const [bare] = await addPages(db, ids.other, ['f2r']);
    await attachUpload(db, bare!.id, new Uint8Array(await (await image()).arrayBuffer()), {}, root);
    const otherSlug = `w-${ids.other}`;
    const fields = { imageRights: IN_COPYRIGHT, imageAttribution: 'Our photographs' };

    await expect(run(editActions.images, stranger, fields, otherSlug)).rejects.toMatchObject({
      status: 403,
    });
    const refused = await run(
      editActions.images,
      owner,
      { ...fields, imageRights: 'https://example.org/licence' },
      otherSlug,
    );
    expect(refused).toMatchObject({
      status: 400,
      data: { errors: { imageRights: [pageStrings.rights.notListed] } },
    });

    const saved = await run(editActions.images, owner, fields, otherSlug);
    expect(saved).toMatchObject({ form: 'images' });
    const [witness] = await db.select().from(witnesses).where(eq(witnesses.id, ids.other));
    expect(witness).toMatchObject({
      imageRights: IN_COPYRIGHT,
      imageAttribution: 'Our photographs',
    });
    const [row] = await db.select().from(pages).where(eq(pages.id, bare!.id));
    expect(row).toMatchObject({ rights: null, attribution: null });
  });
});

describe('what the reader is told', () => {
  it("gives each image under the page the rights it is under, its witness's where it has none of its own", async () => {
    const [page] = await addPages(db, ids.witness, ['f9r']);
    await attachUpload(db, page!.id, new Uint8Array(await (await image()).arrayBuffer()), {}, root);
    const transcription = newId();
    await db
      .insert(transcriptions)
      .values({ id: transcription, witnessId: ids.witness, name: 'Reader', ownerId: ids.owner });
    const shown = async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const response = (await (zonesOfPage as any)({
        locals: { db, user: owner },
        params: { id: transcription },
        url: new URL(`http://localhost/zones?page=${page!.id}`),
      })) as Response;
      const body = (await response.json()) as {
        pages: { id: string; rights: string | null; attribution: string | null }[];
      };
      return body.pages.find((p) => p.id === page!.id);
    };
    // Nothing set anywhere: an upload is under the installation's licence.
    expect(await shown()).toMatchObject({
      rights: licenceInfo(dataLicence())!.url,
      attribution: null,
    });
    await db
      .update(witnesses)
      .set({ imageRights: IN_COPYRIGHT, imageAttribution: 'The Library' })
      .where(eq(witnesses.id, ids.witness));
    expect(await shown()).toMatchObject({ rights: IN_COPYRIGHT, attribution: 'The Library' });
    await db.update(pages).set({ rights: CC_BY, attribution: null }).where(eq(pages.id, page!.id));
    expect(await shown()).toMatchObject({ rights: CC_BY, attribution: null });
    await db.delete(transcriptions).where(eq(transcriptions.id, transcription));
  });
});
