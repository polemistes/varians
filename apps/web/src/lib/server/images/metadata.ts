/**
 * What an image file says of itself beside its picture, taken out of an
 * upload before it is stored: a photograph from a telephone tells where and
 * when it was taken, with what, and often by whom, and the originals are
 * served to everyone and go into the archives.
 *
 * The file is not encoded anew: its own structure is walked, and only the
 * parts named here as needed to show the picture are kept, byte for byte. So
 * whatever a camera or a program may put in a file is left out without having
 * to be known. Kept with the picture are its colour profile and its
 * orientation, which is written back as the one entry of a new EXIF block
 * where the format keeps it there.
 *
 * - JPEG: a list of segments. The frame, the tables and the scans are kept,
 *   with JFIF (without its thumbnail), Adobe's colour transform and the ICC
 *   profile. What follows the end of the picture (previews, gain maps and the
 *   like, with metadata of their own) goes.
 * - PNG and WebP: a list of chunks, kept or left out in the same way.
 * - TIFF: tables of tags that point into the file, so nothing can be moved.
 *   The tags not needed are taken out of their tables, and every byte that
 *   neither a table nor a tag kept points to is made zero.
 */

import { crc32 } from 'node:zlib';

export type MetadataFormat = 'jpeg' | 'png' | 'webp' | 'tiff';

/** The file is not built as its format says, so that it cannot be known what is in it. */
export class ImageStructureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageStructureError';
  }
}

/**
 * The image without its metadata. `orientation` is the one it is to be shown
 * in (EXIF's 1 to 8), as the reader of the image found it.
 */
export function withoutMetadata(
  image: Buffer,
  format: MetadataFormat,
  orientation: number | undefined,
): Buffer {
  const turned = orientation !== undefined && orientation >= 2 && orientation <= 8;
  const exif = turned ? orientationExif(orientation) : null;
  try {
    switch (format) {
      case 'jpeg':
        return cleanJpeg(image, exif);
      case 'png':
        return cleanPng(image, exif);
      case 'webp':
        return cleanWebp(image, exif);
      case 'tiff':
        return cleanTiff(image);
    }
  } catch (cause) {
    // A read past the end of the file.
    if (cause instanceof RangeError) throw new ImageStructureError(cause.message);
    throw cause;
  }
}

/** An EXIF block (a small TIFF) that says the orientation and nothing else. */
function orientationExif(orientation: number): Buffer {
  const out = Buffer.alloc(26);
  out.write('MM', 0, 'latin1');
  out.writeUInt16BE(42, 2);
  out.writeUInt32BE(8, 4);
  out.writeUInt16BE(1, 8);
  out.writeUInt16BE(ORIENTATION, 10);
  out.writeUInt16BE(3, 12);
  out.writeUInt32BE(1, 14);
  out.writeUInt16BE(orientation, 18);
  return out;
}

const ORIENTATION = 274;

// JPEG

const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');

/** Whether a segment of a JPEG is needed to show the picture. */
function keepsSegment(marker: number, content: Buffer): boolean {
  const starts = (name: string) => content.subarray(0, name.length).toString('latin1') === name;
  if (marker === 0xe0) return starts('JFIF\0');
  if (marker === 0xe2) return starts('ICC_PROFILE\0');
  if (marker === 0xee) return starts('Adobe');
  // Frames and tables; not the other application segments, nor comments.
  return (marker >= 0xc0 && marker <= 0xcf) || (marker >= 0xda && marker <= 0xdf);
}

function cleanJpeg(image: Buffer, exif: Buffer | null): Buffer {
  if (image.readUInt16BE(0) !== 0xffd8) throw new ImageStructureError('Not a JPEG.');
  const out: Buffer[] = [];
  let jfif: Buffer | null = null;
  let at = 2;
  let scans = 0;
  for (;;) {
    // To the next marker; what stands between two segments belongs to neither. A file cut short ends here.
    while (at < image.length && image[at] !== 0xff) at++;
    while (at < image.length && image[at] === 0xff) at++;
    if (at >= image.length) break;
    const marker = image[at]!;
    at++;
    if (marker === 0xd9) break;
    // A zero after 0xff, a restart or a marker without content, outside a scan.
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    const length = image.readUInt16BE(at);
    if (length < 2) throw new ImageStructureError('A segment of the JPEG has no length.');
    let end = at + length;
    if (end > image.length) throw new ImageStructureError('A segment of the JPEG is cut short.');
    const content = image.subarray(at + 2, end);
    const kept = keepsSegment(marker, content);
    if (marker === 0xda) {
      // The scan's own data: until a marker that is no restart.
      scans++;
      for (;;) {
        end = image.indexOf(0xff, end);
        const next = end < 0 ? undefined : image[end + 1];
        if (next === undefined) end = image.length;
        else if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) end += 2;
        else if (next === 0xff) end++;
        else break;
        if (end >= image.length) break;
      }
    }
    if (kept) {
      if (marker === 0xe0) jfif ??= jfifSegment(content);
      else out.push(Buffer.from([0xff, marker]), image.subarray(at, end));
    }
    at = end;
  }
  if (scans === 0) throw new ImageStructureError('The JPEG has no picture.');
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...(jfif ? [jfif] : []),
    ...(exif ? [segmentOf(0xe1, Buffer.concat([EXIF_HEADER, exif]))] : []),
    ...out,
    Buffer.from([0xff, 0xd9]),
  ]);
}

function segmentOf(marker: number, content: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(content.length + 2, 2);
  return Buffer.concat([head, content]);
}

/** JFIF's version and density, without its thumbnail. */
function jfifSegment(content: Buffer): Buffer {
  const own = Buffer.alloc(14);
  content.copy(own, 0, 0, Math.min(12, content.length));
  return segmentOf(0xe0, own);
}

// PNG

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The chunks that make the picture, its colours and its size, and those of an animation. */
const PNG_KEPT = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'cICP',
  'mDCV',
  'cLLI',
  'sBIT',
  'bKGD',
  'hIST',
  'pHYs',
  'acTL',
  'fcTL',
  'fdAT',
]);

function cleanPng(image: Buffer, exif: Buffer | null): Buffer {
  if (!image.subarray(0, 8).equals(PNG_SIGNATURE)) throw new ImageStructureError('Not a PNG.');
  const out: Buffer[] = [PNG_SIGNATURE];
  let at = 8;
  let pictured = false;
  while (at + 12 <= image.length) {
    const length = image.readUInt32BE(at);
    const type = image.toString('latin1', at + 4, at + 8);
    const end = at + 12 + length;
    if (end > image.length) throw new ImageStructureError('A chunk of the PNG is cut short.');
    if (type === 'IDAT' && !pictured) {
      pictured = true;
      if (exif) out.push(pngChunk('eXIf', exif));
    }
    if (PNG_KEPT.has(type)) out.push(image.subarray(at, end));
    at = end;
    if (type === 'IEND') break;
  }
  if (!pictured) throw new ImageStructureError('The PNG has no picture.');
  return Buffer.concat(out);
}

function pngChunk(type: string, content: Buffer): Buffer {
  const named = Buffer.concat([Buffer.from(type, 'latin1'), content]);
  const out = Buffer.alloc(named.length + 8);
  out.writeUInt32BE(content.length, 0);
  named.copy(out, 4);
  out.writeUInt32BE(crc32(named), named.length + 4);
  return out;
}

// WebP

const WEBP_KEPT = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ICCP', 'ANIM', 'ANMF']);
const WEBP_HAS_EXIF = 0x08;
const WEBP_HAS_XMP = 0x04;

function cleanWebp(image: Buffer, exif: Buffer | null): Buffer {
  if (image.toString('latin1', 0, 4) !== 'RIFF' || image.toString('latin1', 8, 12) !== 'WEBP')
    throw new ImageStructureError('Not a WebP.');
  const until = Math.min(image.length, 8 + image.readUInt32LE(4));
  const out: Buffer[] = [];
  let at = 12;
  let pictured = false;
  let extended = false;
  while (at + 8 <= until) {
    const type = image.toString('latin1', at, at + 4);
    const length = image.readUInt32LE(at + 4);
    if (at + 8 + length > image.length)
      throw new ImageStructureError('A chunk of the WebP is cut short.');
    if (WEBP_KEPT.has(type)) {
      const content = Buffer.from(image.subarray(at + 8, at + 8 + length));
      if (type === 'VP8X') {
        extended = true;
        content[0] = content[0]! & ~(WEBP_HAS_EXIF | WEBP_HAS_XMP);
        if (exif) content[0] |= WEBP_HAS_EXIF;
      }
      if (type.startsWith('VP8') && type !== 'VP8X') pictured = true;
      if (type === 'ANMF') pictured = true;
      out.push(riffChunk(type, content));
    }
    // A chunk of an odd length is followed by one byte that is no part of it.
    at += 8 + length + (length % 2);
  }
  if (!pictured) throw new ImageStructureError('The WebP has no picture.');
  // Only an extended file has a place for EXIF, and so an orientation.
  if (exif && extended) out.push(riffChunk('EXIF', exif));
  const body = Buffer.concat(out);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

function riffChunk(type: string, content: Buffer): Buffer {
  const out = Buffer.alloc(8 + content.length + (content.length % 2));
  out.write(type, 0, 'latin1');
  out.writeUInt32LE(content.length, 4);
  content.copy(out, 8);
  return out;
}

// TIFF

/** The tags that say how the picture is laid out, coded and coloured, by their numbers in TIFF 6 and its supplements. */
const TIFF_KEPT = new Set([
  254, 255, 256, 257, 258, 259, 262, 263, 264, 265, 266, 273, 274, 277, 278, 279, 280, 281, 282,
  283, 284, 290, 291, 292, 293, 296, 297, 301, 317, 318, 319, 320, 321, 322, 323, 324, 325, 326,
  327, 328, 330, 332, 334, 336, 338, 339, 340, 341, 342, 347, 512, 513, 514, 515, 517, 518, 519,
  520, 521, 529, 530, 531, 532, 32995, 32996, 32997, 32998, 34675, 37439, 50674,
]);
/** The parts of the picture: where each begins, and how long each is. */
const TIFF_DATA: [offsets: number, lengths: number][] = [
  [273, 279],
  [324, 325],
  [513, 514],
];
const SUB_IFDS = 330;
/** Tables of the older JPEG in TIFF, given by where they begin alone; none is longer than this. */
const OLD_JPEG_TABLES = [519, 520, 521];
const OLD_JPEG_TABLE_LENGTH = 1024;

/** The size of a value of each type. */
const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
  13: 4,
  16: 8,
  17: 8,
  18: 8,
};

function cleanTiff(image: Buffer): Buffer {
  const order = image.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') throw new ImageStructureError('Not a TIFF.');
  const little = order === 'II';
  const u16 = (b: Buffer, at: number) => (little ? b.readUInt16LE(at) : b.readUInt16BE(at));
  const u32 = (b: Buffer, at: number) => (little ? b.readUInt32LE(at) : b.readUInt32BE(at));
  const u64 = (b: Buffer, at: number) =>
    Number(little ? b.readBigUInt64LE(at) : b.readBigUInt64BE(at));
  const version = u16(image, 2);
  if (version !== 42 && version !== 43) throw new ImageStructureError('Not a TIFF.');
  // The large variant has addresses and counts of eight bytes.
  const big = version === 43;
  const word = big ? 8 : 4;
  const address = big ? u64 : u32;
  const countSize = big ? 8 : 2;
  const entrySize = big ? 20 : 12;

  const out = Buffer.from(image);
  /** The stretches of the file that something kept points to, from and to. */
  const kept: [number, number][] = [[0, big ? 16 : 8]];
  const keep = (from: number, length: number) => {
    if (from + length > image.length) throw new ImageStructureError('The TIFF is cut short.');
    kept.push([from, from + length]);
  };
  /** The numbers a tag holds. */
  const numbers = (at: number): number[] => {
    const type = u16(image, at + 2);
    const size = TIFF_TYPE_SIZES[type] ?? 0;
    const count = address(image, at + 4);
    const from = size * count > word ? address(image, at + 4 + word) : at + 4 + word;
    if (count > image.length) throw new ImageStructureError('A tag of the TIFF is out of bounds.');
    return Array.from({ length: count }, (_, k) => {
      const place = from + k * size;
      if (size === 2) return u16(image, place);
      return size === 8 ? u64(image, place) : size === 4 ? u32(image, place) : image[place]!;
    });
  };

  const seen = new Set<number>();
  const pending = [address(image, big ? 8 : 4)];
  while (pending.length) {
    const table = pending.pop()!;
    if (table === 0 || seen.has(table)) continue;
    seen.add(table);
    const count = big ? u64(image, table) : u16(image, table);
    const first = table + countSize;
    const end = first + count * entrySize;
    if (count > image.length || end + word > image.length)
      throw new ImageStructureError('A table of the TIFF is out of bounds.');
    const tags = new Map<number, number>();
    let to = first;
    for (let at = first; at < end; at += entrySize) {
      const tag = u16(image, at);
      if (!TIFF_KEPT.has(tag)) continue;
      tags.set(tag, at);
      image.copy(out, to, at, at + entrySize);
      to += entrySize;
      const size = (TIFF_TYPE_SIZES[u16(image, at + 2)] ?? 0) * address(image, at + 4);
      if (size > word) keep(address(image, at + 4 + word), size);
    }
    // The table closed up over the tags taken out, and the address of the next after it.
    const left = (to - first) / entrySize;
    if (big) {
      if (little) out.writeBigUInt64LE(BigInt(left), table);
      else out.writeBigUInt64BE(BigInt(left), table);
    } else if (little) out.writeUInt16LE(left, table);
    else out.writeUInt16BE(left, table);
    image.copy(out, to, end, end + word);
    keep(table, to + word - table);
    pending.push(address(image, end));

    for (const [offsets, lengths] of TIFF_DATA) {
      const starts = tags.has(offsets) ? numbers(tags.get(offsets)!) : [];
      const sizes = tags.has(lengths) ? numbers(tags.get(lengths)!) : [];
      if (starts.length > sizes.length)
        throw new ImageStructureError('The TIFF does not say how long its picture is.');
      // A stretch said to go on beyond the end of the file has what there is.
      starts.forEach((from, k) => {
        const length = Math.min(sizes[k]!, image.length - from);
        if (length > 0) kept.push([from, from + length]);
      });
    }
    for (const tag of OLD_JPEG_TABLES)
      if (tags.has(tag))
        for (const from of numbers(tags.get(tag)!))
          kept.push([from, Math.min(image.length, from + OLD_JPEG_TABLE_LENGTH)]);
    if (tags.has(SUB_IFDS)) pending.push(...numbers(tags.get(SUB_IFDS)!));
  }

  let at = 0;
  for (const [from, to] of kept.sort((a, b) => a[0] - b[0])) {
    if (from > at) out.fill(0, at, from);
    at = Math.max(at, to);
  }
  out.fill(0, at);
  return out;
}
