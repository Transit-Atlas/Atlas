// CIV-5489 (Ryan, twice: "what happened to removing the word 'Atlas' from the 3 of these cards"): the home page's product cards are named
// by the footer's short names, and Live's, Studio's and the MCP's links drop "Atlas" (the Map card keeps MAP_LINK, the one map link).
import { describe, expect, it } from 'vitest';
import { PRODUCT_CARDS } from '../productCards';
import { PAGE_NAMES } from '../../../shared/pageNames';
import { LIVE_MAP_TITLE } from '../../../shared/liveWording';

describe('home product cards use short names (CIV-5489)', () => {
  it('titles are the footer\'s short names, with no "Atlas"', () => {
    expect([PRODUCT_CARDS.map.cardTitle, PRODUCT_CARDS.live.cardTitle, PRODUCT_CARDS.studio.cardTitle, PRODUCT_CARDS.mcp.cardTitle])
      .toEqual([PAGE_NAMES.map, LIVE_MAP_TITLE, PAGE_NAMES.studio, PAGE_NAMES.mcp]);
    for (const c of Object.values(PRODUCT_CARDS)) expect(c.cardTitle).not.toMatch(/Atlas/);
  });

  it('Live, Studio and MCP links have no "Atlas"', () => {
    for (const c of [PRODUCT_CARDS.live, PRODUCT_CARDS.studio, PRODUCT_CARDS.mcp]) expect(c.link).not.toMatch(/Atlas/);
  });
});

// CIV-5489 follow-up (Ryan picked 1: Map and Live looked the same): the product cards' tints are spread across the scale.
describe('home product cards take distinct tints', () => {
  it('no two cards share a tint or take neighbouring tiers first', async () => {
    const { spreadCardColours } = await import('../../components/FeatureCard');
    const { HEADWAY_TIERS } = await import('../../../shared/config');
    const c = spreadCardColours(HEADWAY_TIERS, 4);
    expect(new Set(c).size).toBe(4);
    expect(c[1]).not.toBe(HEADWAY_TIERS[1].color);
    expect(c).not.toContain(HEADWAY_TIERS[HEADWAY_TIERS.length - 1].color);
  });
});
