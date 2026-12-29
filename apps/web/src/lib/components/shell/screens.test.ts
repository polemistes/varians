import { describe, expect, it } from 'vitest';
import { guide } from '$lib/guide/source';
import { guideLink, guideSection } from './screens';

describe('the guide from the screens that fill the window', () => {
  it('opens at the section on the screen, in a new tab', () => {
    expect(guideLink('/transcriptions/01JABC')).toEqual({
      href: '/guide#transcribing',
      newTab: true,
    });
    expect(guideLink('/transcriptions/01JABC/v/2')).toMatchObject({ newTab: true });
    expect(guideLink('/editions/lysistrata/edit')).toEqual({
      href: '/guide#the-editor',
      newTab: true,
    });
  });

  it('opens at its beginning, in the same tab, from every other page', () => {
    for (const path of ['/', '/witnesses/ravennas-429', '/editions/lysistrata', '/editions/edit'])
      expect(guideLink(path)).toEqual({ href: '/guide', newTab: false });
  });

  it('names headings the guide has', () => {
    const ids = guide.headings.map((h) => h.id);
    expect(ids).toContain(guideSection('/transcriptions/x'));
    expect(ids).toContain(guideSection('/editions/x/edit'));
  });
});
