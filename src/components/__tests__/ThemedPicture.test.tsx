// CIV-6129: a page holds each picture's light and dark version and CSS shows one. `lazy` is what stops the hidden one downloading,
// and it needs `src` set after it (React sets attributes in order, and a browser starts fetching as soon as it has a src).
import { renderToString } from 'react-dom/server';
import { existsSync } from 'node:fs';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FeatureCardPicture } from '../FeatureCard';
import { PageHero } from '../FeaturePageSections';
import ThemedPicture from '../ui/ThemedPicture';

describe('a picture with a light and a dark version', () => {
  it.each([
    ['ThemedPicture', <ThemedPicture base="/assets/about/a" ext="webp" className="pic" />],
    ['ThemedPicture with a phone size', <ThemedPicture base="/assets/about/a" ext="webp" className="pic" phone />],
    ['FeatureCardPicture', <FeatureCardPicture base="/assets/planners/a" />],
  ])('%s: both are in the page, each lazy before its src', (_name, picture) => {
    const imgs = renderToString(picture).match(/<img[^>]*>/g) ?? [];
    expect(imgs).toHaveLength(2);
    expect(imgs.filter(i => i.includes('-light.webp'))).toHaveLength(1);
    expect(imgs.filter(i => i.includes('-dark.webp'))).toHaveLength(1);
    for (const img of imgs) {
      expect(img).toContain('loading="lazy"');
      expect(img.indexOf('loading=')).toBeLessThan(img.indexOf(' src='));
    }
  });

  // CIV-6294: the picture at the top of About, For Transit Planners and For Researchers.
  it.each(['/assets/about/atlas-routes-toronto', '/assets/planners/hero'])('%s: phones get its smaller version, which exists', base => {
    const html = renderToString(<MemoryRouter><PageHero title="t" intro="i" picture={base} /></MemoryRouter>);
    for (const theme of ['light', 'dark']) {
      expect(html).toContain(`media="(max-width: 639px)" srcSet="${base}-phone-${theme}.webp"`);
      expect(existsSync(`public${base}-phone-${theme}.webp`)).toBe(true);
    }
  });
});
