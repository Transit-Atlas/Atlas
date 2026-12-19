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

// CIV-6351 / CIV-6353 (Ryan, 2026-12-18: "I thought we could add a couple big card style cards like on the dev homepage instead
// of the minis ngl"): the public home page's Compare and agency-borders points are the same shared FeatureCard, never a Card copy.
describe('the public home page\'s big cards are the shared feature card (CIV-6351)', () => {
  it('Compare and agency borders are FeatureCards on the shared list, and no mini card for them is left', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/pages/AboutPage.tsx'), 'utf8');
    const start = src.indexOf('data-about-big-cards');
    const section = src.slice(start, src.indexOf('</div>', start));
    expect(section).toContain('FEATURE_CARD_SIZES.full.list');
    expect(section).toContain('<FeatureCard ');
    expect(section).not.toMatch(/<Card\b|grid-cols-|aspect-/);
    expect(src).toMatch(/ABOUT_BORDERS_CARD, picture: 'card-agency'/);
    expect(src).toMatch(/ABOUT_COMPARE_CARD, picture: 'card-compare'/);
    expect(src).toMatch(/ABOUT_ANY_TIME_CARD, picture: 'card-frequency'/);
    expect(src).not.toMatch(/data-compare-card|compareCardColour/);
  });
  // CIV-6351 (Ryan, 2026-12-18: "Why the minis still if we have the big ones now"): no Where / When / How often minis are left,
  // and the big cards take their colours from the card colour rule (CIV-5550), never a page's own pick.
  it('no mini cards are left, and the big cards ask the colour rule', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/pages/AboutPage.tsx'), 'utf8');
    expect(src).not.toMatch(/<Card\b|QUESTIONS|questionCardColours/);
    expect(src).toMatch(/featureCardColours\(tiers, bigCards\.map\(\(\) => false\), 'map'\)/);
  });
});
