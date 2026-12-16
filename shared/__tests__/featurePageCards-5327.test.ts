import { describe, expect, it } from 'vitest';
import { FEATURE_WAYS, FEATURES_INVENTORY, PAGE_CARDS, cardWords } from '../featureInventory';
import { AI_ASSISTANT_COPY, LIVE_PRODUCT_COPY, PLANNERS_COPY, RESEARCHERS_COPY, STUDIO_PRODUCT_COPY, mcpProductCopy } from '../noticeCopy/marketingCards';

// CIV-5327: pages show only the inventory's cards, in its order; every page card is one of its wordings.
describe('pages read their feature cards from the inventory (CIV-5327)', () => {
  it('every card each page renders is a wording the inventory lists', () => {
    const ways = Object.values(FEATURE_WAYS).flatMap(w => Object.values(w));
    const mcp = mcpProductCopy({ title: '', text: '' }, null).cards;
    const shown = [...Object.values(PLANNERS_COPY.cards), ...Object.values(RESEARCHERS_COPY.cards), ...Object.values(LIVE_PRODUCT_COPY.cards), ...Object.values(STUDIO_PRODUCT_COPY.cards), AI_ASSISTANT_COPY.aboutCard, ...mcp];
    const unlisted = shown.filter(c => !ways.some(w => w === c || (w.title === c.title && c.text.startsWith(w.text)))).map(c => c.title);
    expect(unlisted).toEqual([]);
  });
  it('each page list names real wordings of known features', () => {
    const keys = new Set(FEATURES_INVENTORY.map(f => f.key));
    for (const cards of Object.values(PAGE_CARDS)) for (const c of cards) {
      expect(keys.has(c.feature), c.feature).toBe(true);
      expect(cardWords(c), `${c.feature}.${c.way}`).toBeTruthy();
    }
  });
  it('Studio shows Live\'s "How a Route Did This Week" after Slowest Stretches, and its pages come from the lists', () => {
    const titles = PAGE_CARDS.studio.map(c => cardWords(c).title);
    expect(titles.indexOf(LIVE_PRODUCT_COPY.cards.week.title)).toBe(titles.indexOf('Slowest Stretches') + 1);
    const showing = (Object.entries(PAGE_CARDS) as [string, readonly { feature: string; way: string }[]][]).filter(([, cards]) => cards.some(c => c.feature === 'lateness' && c.way === 'live')).map(([p]) => p);
    expect(showing).toEqual(['live', 'studio']);
  });
  it('the MCP page keeps its cards in order, with the tested card last, by the demo card (CIV-5692)', () => {
    const tested = { title: 'Tested', text: 'x' };
    const copy = mcpProductCopy({ title: '', text: 'c' }, tested);
    expect(copy.cards.map(c => c.title)).toEqual([AI_ASSISTANT_COPY.cards.ask.title, AI_ASSISTANT_COPY.cards.covers.title, AI_ASSISTANT_COPY.cards.hosted.title]);
    expect(copy.closing).toBe(tested);
  });
});
