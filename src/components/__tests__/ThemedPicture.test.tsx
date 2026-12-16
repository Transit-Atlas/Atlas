// CIV-6129: a page holds each picture's light and dark version and CSS shows one. `lazy` is what stops the hidden one downloading,
// and it needs `src` set after it (React sets attributes in order, and a browser starts fetching as soon as it has a src).
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FeatureCardPicture } from '../FeatureCard';
import ThemedPicture from '../ui/ThemedPicture';

describe('a picture with a light and a dark version', () => {
  it.each([
    ['ThemedPicture', <ThemedPicture base="/assets/about/a" ext="webp" className="pic" />],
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
});
