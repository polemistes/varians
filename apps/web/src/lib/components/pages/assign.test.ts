import { describe, expect, it } from 'vitest';
import { emptyPagesFrom, placeFiles, type PageSlot } from './assign';

/** Pages from their labels; a label ending in `*` has an image. */
function pagesOf(...labels: string[]): PageSlot[] {
  return labels.map((label) => ({
    id: `id-${label.replace('*', '')}`,
    label: label.replace('*', ''),
    imageKind: label.endsWith('*') ? 'upload' : null,
  }));
}

const named = (...names: string[]) => names.map((name) => ({ name }));

/** The placements as `file>page`, with `+` for a new page. */
function shape(files: string[], pages: PageSlot[], from: string | null = null): string[] {
  return placeFiles(named(...files), pages, from).map(
    (p) => `${p.file.name}>${p.page ? p.page.label : '+'}`,
  );
}

describe('the pages that take an image', () => {
  it('are those without one, in order', () => {
    const pages = pagesOf('1r', '1v*', '2r', '2v');
    expect(emptyPagesFrom(pages, null).map((p) => p.label)).toEqual(['1r', '2r', '2v']);
  });

  it('begin at the page chosen', () => {
    const pages = pagesOf('1r', '1v', '2r', '2v');
    expect(emptyPagesFrom(pages, 'id-2r').map((p) => p.label)).toEqual(['2r', '2v']);
  });

  it('begin after a chosen page that has an image itself', () => {
    const pages = pagesOf('1r', '1v*', '2r', '2v');
    expect(emptyPagesFrom(pages, 'id-1v').map((p) => p.label)).toEqual(['2r', '2v']);
  });

  it('are all of them where the page chosen is not among the pages', () => {
    const pages = pagesOf('1r', '1v');
    expect(emptyPagesFrom(pages, 'gone')).toHaveLength(2);
  });

  it('are none where every page has an image or there are no pages', () => {
    expect(emptyPagesFrom(pagesOf('1r*', '1v*'), null)).toEqual([]);
    expect(emptyPagesFrom([], null)).toEqual([]);
  });
});

describe('placing files on pages', () => {
  it('gives the files in the order of their names the pages in order', () => {
    const pages = pagesOf('1r', '1v', '2r', '2v');
    expect(shape(['p2.jpg', 'p1.jpg', 'p3.jpg', 'p4.jpg'], pages)).toEqual([
      'p1.jpg>1r',
      'p2.jpg>1v',
      'p3.jpg>2r',
      'p4.jpg>2v',
    ]);
  });

  it('reads the numbers in the names as numbers', () => {
    const pages = pagesOf('1', '2', '3');
    expect(shape(['scan-10.tif', 'scan-9.tif', 'scan-2.tif'], pages)).toEqual([
      'scan-2.tif>1',
      'scan-9.tif>2',
      'scan-10.tif>3',
    ]);
  });

  it('skips the pages that have an image', () => {
    const pages = pagesOf('1r*', '1v', '2r*', '2v');
    expect(shape(['a.jpg', 'b.jpg'], pages)).toEqual(['a.jpg>1v', 'b.jpg>2v']);
  });

  it('makes new pages of the files after the last page without an image', () => {
    const pages = pagesOf('1r', '1v');
    expect(shape(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'], pages)).toEqual([
      'a.jpg>1r',
      'b.jpg>1v',
      'c.jpg>+',
      'd.jpg>+',
    ]);
  });

  it('makes new pages of every file where no page is without an image', () => {
    expect(shape(['a.jpg', 'b.jpg'], pagesOf('1r*', '1v*'))).toEqual(['a.jpg>+', 'b.jpg>+']);
    expect(shape(['a.jpg'], [])).toEqual(['a.jpg>+']);
  });

  it('begins at the page chosen and leaves the pages before it', () => {
    const pages = pagesOf('1r', '1v', '2r', '2v');
    expect(shape(['a.jpg', 'b.jpg', 'c.jpg'], pages, 'id-1v')).toEqual([
      'a.jpg>1v',
      'b.jpg>2r',
      'c.jpg>2v',
    ]);
  });

  it('places nothing where there are no files', () => {
    expect(placeFiles([], pagesOf('1r'), null)).toEqual([]);
  });

  it('keeps files of the same name in the order given', () => {
    const files = [
      { name: 'a.jpg', from: 'first' },
      { name: 'a.jpg', from: 'second' },
    ];
    const placed = placeFiles(files, pagesOf('1r', '1v'), null);
    expect(placed.map((p) => p.file.from)).toEqual(['first', 'second']);
  });
});
