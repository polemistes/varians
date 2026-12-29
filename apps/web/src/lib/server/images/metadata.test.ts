import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ImageStructureError, withoutMetadata, type MetadataFormat } from './metadata';
import { acceptUpload, probeImage } from './tiles';

/** What the fixtures say of themselves. None of it is of a real person, thing or place. */
const SECRETS = ['Nemo Nusquam', 'Camera Ficta', '1999:01:02', 'Utopia', 'Verbum Occultum'];

const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:source="Utopia"/></rdf:RDF></x:xmpmeta>`;

/** An image of noise, wider than high, as a camera held upright stores it. */
function noise(width = 320, height = 200) {
  const raw = Buffer.alloc(width * height * 3);
  let seed = 11;
  for (let i = 0; i < raw.length; i++) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    raw[i] = (seed >> 16) & 0xff;
  }
  return sharp(raw, { raw: { width, height, channels: 3 } });
}

/** The image as a telephone would have it: a place, a device, a name and a date, a colour profile, turned a quarter. */
function photograph(image = noise()) {
  return image
    .withMetadata({ orientation: 6 })
    .withIccProfile('p3')
    .withExif({
      IFD0: {
        Make: 'Camera Ficta',
        Artist: 'Nemo Nusquam',
        DateTime: '1999:01:02 03:04:05',
      },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '1/1 2/1 3/1',
        GPSLongitudeRef: 'E',
        GPSLongitude: '4/1 5/1 6/1',
      },
    })
    .withXmp(XMP);
}

/** A tag for a table of a TIFF: its number, its type, how many values, and their bytes. */
type Tag = [number: number, type: number, count: number, content: Buffer];

/** A table of tags to stand at a place in a TIFF: the values that do not fit in it follow it. */
function tiffTable(tags: Tag[], place: number, next: number, big: boolean, little: boolean) {
  const word = big ? 8 : 4;
  const write = (out: Buffer, value: number, at: number, size: number) => {
    if (size === 8 && little) out.writeBigUInt64LE(BigInt(value), at);
    else if (size === 8) out.writeBigUInt64BE(BigInt(value), at);
    else if (little) out.writeUIntLE(value, at, size);
    else out.writeUIntBE(value, at, size);
  };
  const entry = 4 + 2 * word;
  const countSize = big ? 8 : 2;
  const table = Buffer.alloc(countSize + tags.length * entry + word);
  write(table, tags.length, 0, countSize);
  const values: Buffer[] = [];
  let free = place + table.length;
  [...tags]
    .sort((a, b) => a[0] - b[0])
    .forEach(([number, type, count, content], k) => {
      const at = countSize + k * entry;
      write(table, number, at, 2);
      write(table, type, at + 2, 2);
      write(table, count, at + 4, word);
      if (content.length <= word) content.copy(table, at + 4 + word);
      else {
        write(table, free, at + 4 + word, word);
        values.push(content);
        free += content.length;
      }
    });
  write(table, next, table.length - word, word);
  return Buffer.concat([table, ...values]);
}

/**
 * A TIFF as a camera's or a program's would be, which libvips does not write:
 * the first table written again at the end of the file with a device, a name,
 * a date and an IPTC record, a table of EXIF and one of a place. The first
 * table, no longer pointed to, stays in the file as programs leave it, and so
 * do a few words that nothing points to.
 */
function tagged(image: Buffer): Buffer {
  const big = image.readUInt16LE(2) === 43;
  const word = big ? 8 : 4;
  const number = (at: number, size: number) =>
    size === 8 ? Number(image.readBigUInt64LE(at)) : image.readUIntLE(at, size);
  const table = number(big ? 8 : 4, word);
  const count = number(table, big ? 8 : 2);
  const first = table + (big ? 8 : 2);
  const entry = 4 + 2 * word;
  const sizes: Record<number, number> = { 3: 2, 4: 4, 5: 8, 12: 8, 13: 4, 16: 8 };
  const tags: Tag[] = [];
  for (let at = first; at < first + count * entry; at += entry) {
    const type = number(at + 2, 2);
    const values = number(at + 4, word);
    const length = values * (sizes[type] ?? 1);
    const from = length > word ? number(at + 4 + word, word) : at + 4 + word;
    tags.push([number(at, 2), type, values, image.subarray(from, from + length)]);
  }
  const text = (tag: number, value: string): Tag => {
    const content = Buffer.from(`${value}\0`, 'latin1');
    return [tag, 2, content.length, content];
  };
  const address = (tag: number, value: number): Tag => {
    const content = Buffer.alloc(4);
    content.writeUInt32LE(value);
    return [tag, 4, 1, content];
  };
  const loose = Buffer.from('Verbum Occultum ', 'latin1');
  const placeOfPlace = image.length + loose.length;
  const degrees = Buffer.alloc(24, 1);
  const place = tiffTable([text(1, 'N'), [2, 5, 3, degrees]], placeOfPlace, 0, big, true);
  const placeOfExif = placeOfPlace + place.length;
  const exif = tiffTable([text(36867, '1999:01:02 03:04:05')], placeOfExif, 0, big, true);
  const placeOfTable = placeOfExif + exif.length;
  const again = tiffTable(
    [
      ...tags,
      text(271, 'Camera Ficta'),
      text(315, 'Nemo Nusquam'),
      text(306, '1999:01:02 03:04:05'),
      text(33723, 'Utopia'),
      address(34665, placeOfExif),
      address(34853, placeOfPlace),
    ],
    placeOfTable,
    number(first + count * entry, word),
    big,
    true,
  );
  const head = Buffer.from(image);
  if (big) head.writeBigUInt64LE(BigInt(placeOfTable), 8);
  else head.writeUInt32LE(placeOfTable, 4);
  return Buffer.concat([head, loose, place, exif, again]);
}

const encoded: Record<string, [MetadataFormat, () => Promise<Buffer>]> = {
  'a JPEG': ['jpeg', () => photograph().jpeg({ quality: 90 }).toBuffer()],
  'a progressive JPEG': [
    'jpeg',
    () => photograph().jpeg({ progressive: true, mozjpeg: true }).toBuffer(),
  ],
  'a PNG': ['png', () => photograph().png().toBuffer()],
  'a PNG with a palette': ['png', () => photograph().png({ palette: true }).toBuffer()],
  'a WebP': ['webp', () => photograph().webp({ quality: 80 }).toBuffer()],
  'a lossless WebP': ['webp', () => photograph().webp({ lossless: true }).toBuffer()],
  'a TIFF': [
    'tiff',
    async () => tagged(await photograph().tiff({ compression: 'none' }).toBuffer()),
  ],
  'a TIFF in tiles, compressed': [
    'tiff',
    async () =>
      tagged(
        await photograph()
          .tiff({ compression: 'lzw', predictor: 'horizontal', tile: true })
          .toBuffer(),
      ),
  ],
  'a TIFF of JPEGs with smaller copies': [
    'tiff',
    async () =>
      tagged(
        await photograph()
          .tiff({ compression: 'jpeg', tile: true, tileWidth: 128, tileHeight: 128, pyramid: true })
          .toBuffer(),
      ),
  ],
  'a large TIFF': [
    'tiff',
    async () =>
      tagged(await photograph().tiff({ compression: 'deflate', bigtiff: true }).toBuffer()),
  ],
};

const pixels = (image: Buffer) => sharp(image).raw().toBuffer();
const says = (image: Buffer, text: string) => image.includes(Buffer.from(text, 'latin1'));

describe('withoutMetadata', () => {
  for (const [name, [format, encode]] of Object.entries(encoded)) {
    it(`leaves of ${name} the picture, its colours and how it is turned`, async () => {
      const image = await encode();
      const before = await sharp(image).metadata();
      // The fixture is what it is to be: it says where, with what and by whom.
      expect(before.format).toBe(format);
      expect(before.orientation).toBe(6);
      expect(SECRETS.filter((secret) => says(image, secret))).toContain('Nemo Nusquam');
      expect(before.xmp).toBeDefined();

      const clean = withoutMetadata(image, format, before.orientation);
      for (const secret of SECRETS) expect(says(clean, secret), secret).toBe(false);
      const after = await sharp(clean).metadata();
      expect(after.xmp).toBeUndefined();
      expect(after.iptc).toBeUndefined();
      expect(after.orientation).toBe(6);
      expect(after.icc?.equals(before.icc!)).toBe(true);
      expect([after.width, after.height, after.channels, after.space]).toEqual([
        before.width,
        before.height,
        before.channels,
        before.space,
      ]);
      expect((await pixels(clean)).equals(await pixels(image))).toBe(true);
      // Nothing is left to take out.
      expect(withoutMetadata(clean, format, after.orientation).equals(clean)).toBe(true);
    });
  }

  it('leaves out of a JPEG its comments, what other programs put in it, and what follows the picture', async () => {
    const image = await noise().jpeg().toBuffer();
    const segment = (marker: number, content: string) => {
      const head = Buffer.from([0xff, marker, 0, 0]);
      head.writeUInt16BE(content.length + 2, 2);
      return Buffer.concat([head, Buffer.from(content, 'latin1')]);
    };
    const full = Buffer.concat([
      image.subarray(0, 2),
      segment(0xe1, 'Exif\0\0 Nemo Nusquam'),
      segment(0xe2, 'MPF\0 Camera Ficta'),
      segment(0xed, 'Photoshop 3.0\0 Utopia'),
      segment(0xfe, 'Verbum Occultum'),
      image.subarray(2),
      // A second picture after the first, as telephones add, with metadata of its own.
      await photograph().jpeg().toBuffer(),
    ]);
    const clean = withoutMetadata(full, 'jpeg', undefined);
    expect(clean.equals(image)).toBe(true);
  });

  it('takes the metadata out of a TIFF written with the high byte first', async () => {
    const short = (tag: number, value: number): Tag => [tag, 3, 1, Buffer.from([0, value, 0, 0])];
    const long = (tag: number, value: number): Tag => [tag, 4, 1, Buffer.from([0, 0, 0, value])];
    const table = tiffTable(
      [
        short(256, 4),
        short(257, 2),
        short(258, 8),
        short(259, 1),
        short(262, 1),
        long(273, 8),
        short(277, 1),
        short(278, 2),
        long(279, 8),
        [315, 2, 13, Buffer.from('Nemo Nusquam\0', 'latin1')],
      ],
      16,
      0,
      false,
      false,
    );
    const picture = Buffer.from([0, 32, 64, 96, 128, 160, 192, 224]);
    const image = Buffer.concat([Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 16]), picture, table]);
    expect(says(image, 'Nemo Nusquam')).toBe(true);
    const clean = withoutMetadata(image, 'tiff', undefined);
    expect(says(clean, 'Nemo')).toBe(false);
    expect(await pixels(clean)).toEqual(await pixels(image));
  });

  it('gives an image without an orientation none', async () => {
    const clean = withoutMetadata(await noise().jpeg().toBuffer(), 'jpeg', undefined);
    expect((await sharp(clean).metadata()).exif).toBeUndefined();
  });

  it('refuses a file it cannot follow', async () => {
    for (const [format, encode] of Object.values(encoded)) {
      const image = await encode();
      expect(() => withoutMetadata(Buffer.from('not an image at all'), format, 1)).toThrow(
        ImageStructureError,
      );
      expect(() => withoutMetadata(image.subarray(0, 60), format, 1)).toThrow(ImageStructureError);
    }
  });
});

describe('an upload', () => {
  let root: string;
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'varians-metadata-'));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('is stored without its metadata, in its original and beside its tiles, and shown upright', async () => {
    for (const [name, [format, encode]] of Object.entries(encoded)) {
      const image = await encode();
      const accepted = await acceptUpload(image, 'page01', { root });
      expect(accepted.format, name).toBe(format);
      // Turned a quarter: higher than wide.
      expect([accepted.width, accepted.height]).toEqual([200, 320]);
      const original = await readFile(path.join(root, accepted.imagePath));
      expect(original.length).toBe(accepted.bytes);
      expect(await probeImage(original)).toMatchObject({ width: 200, height: 320, orientation: 6 });
      const files = await readdir(root, { recursive: true, withFileTypes: true });
      const stored = files.filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
      expect(stored.length).toBeGreaterThan(3);
      for (const file of stored) {
        const content = await readFile(file);
        for (const secret of SECRETS) expect(says(content, secret), `${name}: ${file}`).toBe(false);
        expect(says(content, 'GPS'), `${name}: ${file}`).toBe(false);
      }
    }
  });
});
