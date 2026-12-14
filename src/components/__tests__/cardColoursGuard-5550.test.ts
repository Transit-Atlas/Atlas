// CIV-5550 (Ryan: "Well we should centralize and strategize the colours should we not"): every card colour on a page is decided in
// src/components/cardColours.ts, with the rule written beside it. No page picks a frequency tier itself or types a colour into a card.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../..');
const pages = readdirSync(join(root, 'src/pages')).filter(f => f.endsWith('.tsx')).map(f => `src/pages/${f}`);

describe('card colours come from one place (CIV-5550)', () => {
  it.each(pages)('%s picks no tier and types no card colour', file => {
    const src = readFileSync(join(root, file), 'utf8');
    expect(src.match(/tiers\[[^\]]+\]\.color|tint:\s*['"`]#|color=["'`]#|color=\{['"`]#/g) ?? []).toEqual([]);
  });

  it('the rule is written beside the colours', () => {
    const src = readFileSync(join(root, 'src/components/cardColours.ts'), 'utf8');
    expect(src).toMatch(/The rule:/);
    for (const fn of ['featureCardColours', 'productCardColours', 'productColour', 'questionCardColours']) expect(src).toMatch(new RegExp(`export (const|function) ${fn}\\b`));
  });

  it('each product keeps its own pastel, Map and Live apart, and no two neighbouring built cards share a tint', async () => {
    const { PRODUCT_PASTEL, featureCardColours, productCardColours } = await import('../cardColours');
    const { HEADWAY_TIERS } = await import('../../../shared/config');
    expect(new Set(Object.values(PRODUCT_PASTEL)).size).toBe(4);
    const home = productCardColours(HEADWAY_TIERS, ['map', 'live', 'studio', 'mcp']);
    for (let i = 1; i < home.length; i++) expect(home[i]).not.toBe(home[i - 1]);
    for (const product of ['map', 'live', 'studio', 'mcp'] as const) {
      const cards = featureCardColours(HEADWAY_TIERS, [false, false, false, false, false, false, false], product);
      expect(cards[0]).toBe(home[['map', 'live', 'studio', 'mcp'].indexOf(product)]);
      for (let i = 1; i < cards.length; i++) expect(cards[i]).not.toBe(cards[i - 1]);
      expect(cards).not.toContain(HEADWAY_TIERS[HEADWAY_TIERS.length - 1].color);
    }
    expect(featureCardColours(HEADWAY_TIERS, [false, true, false], 'studio')[1]).toBe(HEADWAY_TIERS[HEADWAY_TIERS.length - 1].color);
  });
});
