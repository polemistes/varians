import { describe, expect, it } from 'vitest';
import {
  IMAGE_RIGHTS,
  imageRightsInForce,
  isCopyable,
  licenceCompatible,
  licenceInfo,
  normalizeRights,
} from './rights.ts';

describe('licences and rights', () => {
  it('knows the data licences by SPDX id', () => {
    expect(licenceInfo('CC-BY-SA-4.0')).toEqual({
      id: 'CC-BY-SA-4.0',
      name: 'CC BY-SA 4.0',
      url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    });
    expect(licenceInfo('GPL-3.0')).toBeNull();
  });

  it('lets CC0 go anywhere, CC BY into CC BY and CC BY-SA, CC BY-SA into CC BY-SA only', () => {
    expect(licenceCompatible('CC0-1.0', 'CC-BY-4.0')).toBe(true);
    expect(licenceCompatible('CC-BY-4.0', 'CC-BY-SA-4.0')).toBe(true);
    expect(licenceCompatible('CC-BY-4.0', 'CC0-1.0')).toBe(false);
    expect(licenceCompatible('CC-BY-SA-4.0', 'CC-BY-4.0')).toBe(false);
    expect(licenceCompatible('CC-BY-SA-4.0', 'CC-BY-SA-4.0')).toBe(true);
  });

  it('lists sixteen statements and copies only the open and no-copyright ones', () => {
    expect(IMAGE_RIGHTS).toHaveLength(16);
    expect(isCopyable('https://creativecommons.org/licenses/by-nc-nd/4.0/')).toBe(true);
    expect(isCopyable('http://rightsstatements.org/vocab/NoC-OKLR/1.0/')).toBe(true);
    expect(isCopyable('http://rightsstatements.org/vocab/InC/1.0/')).toBe(false);
    expect(isCopyable('http://rightsstatements.org/vocab/NKC/1.0/')).toBe(false);
    expect(isCopyable(null)).toBe(false);
  });

  it('reads statements as sources give them', () => {
    expect(normalizeRights('http://creativecommons.org/licenses/by/4.0')).toBe(
      'https://creativecommons.org/licenses/by/4.0/',
    );
    expect(normalizeRights('https://creativecommons.org/licenses/by-sa/4.0/legalcode')).toBe(
      'https://creativecommons.org/licenses/by-sa/4.0/',
    );
    expect(normalizeRights('https://rightsstatements.org/vocab/InC/1.0/')).toBe(
      'http://rightsstatements.org/vocab/InC/1.0/',
    );
    expect(normalizeRights('https://creativecommons.org/licenses/by/3.0/')).toBeNull();
  });

  it('puts an image under its own statement, else that of its witness, else for an upload the data licence', () => {
    const PDM = 'https://creativecommons.org/publicdomain/mark/1.0/';
    const IN_COPYRIGHT = 'http://rightsstatements.org/vocab/InC/1.0/';
    const witness = { rights: IN_COPYRIGHT, attribution: 'The Library' };
    expect(
      imageRightsInForce({ kind: 'upload', rights: PDM, attribution: 'Own' }, witness, 'CC0-1.0'),
    ).toEqual({ rights: PDM, attribution: 'Own', from: 'image' });
    // Its own statement brings its own credit line, or none.
    expect(imageRightsInForce({ kind: 'upload', rights: PDM }, witness, 'CC0-1.0')).toEqual({
      rights: PDM,
      attribution: null,
      from: 'image',
    });
    expect(imageRightsInForce({ kind: 'iiif' }, witness, 'CC0-1.0')).toEqual({
      rights: IN_COPYRIGHT,
      attribution: 'The Library',
      from: 'witness',
    });
    // A credit line of its own stands beside the witness's statement.
    expect(
      imageRightsInForce({ kind: 'iiif', attribution: 'From the manifest' }, witness, null),
    ).toMatchObject({ rights: IN_COPYRIGHT, attribution: 'From the manifest' });
    expect(imageRightsInForce({ kind: 'upload' }, null, 'CC-BY-SA-4.0')).toEqual({
      rights: 'https://creativecommons.org/licenses/by-sa/4.0/',
      attribution: null,
      from: 'licence',
    });
    expect(
      imageRightsInForce({ kind: 'upload' }, { rights: null, attribution: null }, 'CC0-1.0'),
    ).toMatchObject({ rights: 'https://creativecommons.org/publicdomain/zero/1.0/' });
    // A library's image is not the installation's to license.
    expect(imageRightsInForce({ kind: 'iiif' }, null, 'CC-BY-SA-4.0')).toEqual({
      rights: null,
      attribution: null,
      from: null,
    });
    // The data licence is always one of the listed statements, and allows copying.
    for (const licence of ['CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0']) {
      const { rights } = imageRightsInForce({ kind: 'upload' }, null, licence);
      expect(isCopyable(rights)).toBe(true);
    }
  });
});
