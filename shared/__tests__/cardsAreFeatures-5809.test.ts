import { describe, expect, it } from 'vitest';
import { FEATURES_INVENTORY, FEATURE_WAYS, PAGE_CARDS, cardWords, type PageCard } from '../featureInventory';
import { LIVE_PRODUCT_COPY, STUDIO_PRODUCT_COPY, mcpProductCopy } from '../noticeCopy/marketingCards';

/**
 * CIV-5809 (Ryan, on the MCP page's "Your Questions" card: "How is this a feature of the MCP omg"): every feature card is a
 * real feature. A notice or policy line (what Atlas keeps or deletes, privacy, terms) is never a card; it is a plain line
 * where Editorial puts it. The empty picture area on cards with no picture stays (CIV-1873, CIV-4543; manager, 2026-12-14).
 */
const POLICY = /\b(privacy|private|delet\w*|keeps? (the |your )?questions|personal (data|information)|terms of (use|service)|cookies?|we store|retain\w*|stored)\b/i;
const FEATURE_KEYS = new Set(FEATURES_INVENTORY.map(f => f.key));

describe('feature cards are features (CIV-5809)', () => {
  it('every wording in FEATURE_WAYS belongs to a feature in the inventory', () => {
    for (const feature of Object.keys(FEATURE_WAYS)) expect(FEATURE_KEYS, feature).toContain(feature);
  });

  it('no card on any page is a notice or policy line', () => {
    const pageCards = Object.values(PAGE_CARDS).flatMap(list => (list as readonly PageCard[]).map(cardWords));
    const mcp = mcpProductCopy({ title: 'Coverage', text: 'c' }, { title: 'Tested', text: 't' }).cards;
    const product = [...Object.values(LIVE_PRODUCT_COPY.cards), ...Object.values(STUDIO_PRODUCT_COPY.cards)];
    for (const card of [...pageCards, ...mcp, ...product]) {
      expect(`${card.title} ${card.text}`, card.title).not.toMatch(POLICY);
    }
  });

  it('the pattern catches the card Ryan flagged', () => {
    expect('Your Questions Atlas keeps the questions asked through the tool, and deletes yours if you ask.').toMatch(POLICY);
  });
});
