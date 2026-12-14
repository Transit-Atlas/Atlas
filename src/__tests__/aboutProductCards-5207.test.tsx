import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-5207 (Ryan, of the About product cards: "Holy up  these pics are not the same size as the product pahe cards",
// "I meant cards"): About's product cards are the product pages' own card (FeatureCard), laid out the same way, so they
// can't drift to another size.

// CIV-5224: Ryan then picked Mini for About, so the card is the product pages' own FeatureCard at a named size
// (featureCardSizes-5224 checks the sizes); this keeps About from typing a card of its own.
describe('About product cards are the shared feature card (CIV-5207)', () => {
  it('About types no card size of its own', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/pages/AboutPage.tsx'), 'utf8');
    const section = src.slice(src.indexOf('aria-labelledby="products-heading"'), src.indexOf('</section>', src.indexOf('aria-labelledby="products-heading"')));
    expect(section).toContain('<FeatureCard ');
    expect(section).toContain('FEATURE_CARD_SIZES[');
    expect(section).not.toMatch(/<Card\b|pictureSize|grid-cols-|aspect-/);
  });
});
