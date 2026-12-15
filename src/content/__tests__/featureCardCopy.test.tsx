import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AboutPage from '../../pages/AboutPage';
import PlannersPage from '../../pages/PlannersPage';
import ResearchersPage from '../../pages/ResearchersPage';
import { ABOUT_HEADLINE, AI_ASSISTANT_COPY, ATLAS_INTRO_TEXT, RESEARCHERS_INTRO_TEXT, ATLAS_MAP_SUMMARY, DATA_SOURCE_TITLE, LIVE_PRODUCT_COPY, PLANNERS_COPY, REQUEST_DEMO_LABEL, RESEARCHERS_COPY, STUDIO_PRODUCT_COPY, dataSourceText, mcpProductCopy, type FeatureCardCopy } from '../../../shared/noticeCopy';

// Ryan's three rules for the feature cards and the pages that show them (CIV-1793; docs/style/TEXT.md, Words):
// - "The titles should be relatively the same amount of words": at most TITLE_MAX_WORDS (the first card's title has 5).
// - "Dont use the word Atlas in the body text" of a feature card.
// - "it's not just buses": "vehicles", not "bus" or "buses", in the About, For Transit Planners and For Researchers
//   pages' copy and their cards. styleGuard.test.ts checks those files' code; this checks their noticeCopy strings and
//   what the pages render. About's research story tiles are the stories' own words, so they are left out.

/** About five words, with room for a short joining word or two ("How Service Changed, Year by Year" has 6). */
const TITLE_MAX_WORDS = 7;
const words = (text: string) => text.trim().split(/\s+/).length;
const BUS = /\bbus(es)?\b/i;
const ATLAS = /\bAtlas\b/;

const PAGES = { PlannersPage, ResearchersPage };
const copyCards: FeatureCardCopy[] = [...Object.values(PLANNERS_COPY.cards), ...Object.values(RESEARCHERS_COPY.cards)];

/** The rendered feature cards: tinted sections with a heading (the Request a demo card included). */
const featureCards = (container: HTMLElement) =>
  [...container.querySelectorAll('section')].filter(s => s.querySelector('h2') && s.style.background);

describe('feature card copy (CIV-1793)', () => {
  it(`keeps every card title to ${TITLE_MAX_WORDS} words or fewer`, () => {
    for (const { title } of copyCards) expect([title, words(title) <= TITLE_MAX_WORDS]).toEqual([title, true]);
    for (const [name, Page] of Object.entries(PAGES)) {
      const titles = featureCards(render(<Page />).container).map(c => c.querySelector('h2')!.textContent!);
      expect(titles.length, name).toBeGreaterThan(0);
      for (const title of titles) expect([name, title, words(title) <= TITLE_MAX_WORDS]).toEqual([name, title, true]);
    }
  });

  it('never names Atlas in a card’s body text', () => {
    for (const { title, text } of copyCards) expect([title, ATLAS.test(text)]).toEqual([title, false]);
    for (const demo of [PLANNERS_COPY.demo, RESEARCHERS_COPY.demo]) expect([demo, ATLAS.test(demo)]).toEqual([demo, false]);
    for (const [name, Page] of Object.entries(PAGES)) {
      for (const card of featureCards(render(<Page />).container)) {
        const body = [...card.querySelectorAll('p')].map(p => p.textContent).join(' ');
        expect([name, card.querySelector('h2')!.textContent, ATLAS.test(body)]).toEqual([name, card.querySelector('h2')!.textContent, false]);
      }
    }
  });

  it('says "vehicles", not "bus" or "buses", in the pages’ and cards’ copy', () => {
    const strings = [
      ...copyCards.flatMap(c => [c.title, c.text]), PLANNERS_COPY.intro, PLANNERS_COPY.demo, RESEARCHERS_COPY.demo,
      ABOUT_HEADLINE, ATLAS_MAP_SUMMARY, ATLAS_INTRO_TEXT, RESEARCHERS_INTRO_TEXT, DATA_SOURCE_TITLE, dataSourceText('1', 'Canada'), REQUEST_DEMO_LABEL,
    ];
    expect(strings.filter(s => BUS.test(s))).toEqual([]);
    for (const [name, Page] of Object.entries({ ...PAGES, AboutPage })) {
      const { container } = render(<Page />);
      for (const stories of container.querySelectorAll('[role="region"]')) stories.remove();
      expect([name, container.textContent!.match(BUS)?.[0] ?? null]).toEqual([name, null]);
    }
    expect(BUS.test('It also shows how many buses a frequency needs.')).toBe(true);
  });
});

// CIV-4779, under CIV-4713 (Ryan, 2026-12-08: "add atlas to is ok - atlas does xyz is not"; docs/style/TEXT.md): the AI,
// Live and Studio cards may name Atlas as the product someone adds or uses, never as the one acting. "Atlas" followed by
// a verb ("Atlas keeps", "Where Atlas has") or "Atlas to <verb>" fails; "Add Atlas to your…", "the Atlas map" and
// "Atlas’s own figures" pass.
const PRODUCT_WORDS = /^(?:map|Live|Studio|beta|AI)\b/;
const atlasActs = (text: string) => [...text.matchAll(/\bAtlas\b(?!['’]s)\s+(to\s+)?([\w’']+)/g)]
  .filter(([, to, next]) => (to ? !/^(?:your|the|a|an|its|their|our|my|his|her)$/i.test(next) : !PRODUCT_WORDS.test(next)))
  .map(m => m[0]);

// CIV-5545: the MCP cards as its page shows them (mcpProductCopy): the coverage line closes What You Can Ask, so its own
// title is never shown and isn't held to the title rule.
const productCards: FeatureCardCopy[] = [
  ...mcpProductCopy(AI_ASSISTANT_COPY.coverage('600'), AI_ASSISTANT_COPY.tested([{ app: 'Claude', questions: '30 questions' }])).cards,
  ...Object.values(LIVE_PRODUCT_COPY.cards), ...Object.values(STUDIO_PRODUCT_COPY.cards),
  { title: AI_ASSISTANT_COPY.aboutCard.title, text: AI_ASSISTANT_COPY.aboutCard.text },
];

describe('AI, Live and Studio cards name Atlas only as a product (CIV-4713, CIV-4779)', () => {
  it('never has Atlas acting in a card body or demo line', () => {
    const acting = [...productCards.map(c => c.text), LIVE_PRODUCT_COPY.demo, STUDIO_PRODUCT_COPY.demo, AI_ASSISTANT_COPY.access]
      .flatMap(text => atlasActs(text).map(hit => `${hit}: ${text}`));
    expect(acting).toEqual([]);
  });

  it(`keeps every card title to ${TITLE_MAX_WORDS} words or fewer`, () => {
    for (const { title } of productCards) expect([title, words(title) <= TITLE_MAX_WORDS]).toEqual([title, true]);
  });

  it('tells the product from the doer', () => {
    expect(atlasActs('Add Atlas to your existing workplace AI solutions.')).toEqual([]);
    expect(atlasActs('It answers for the agencies on the Atlas map, with Atlas’s own figures.')).toEqual([]);
    expect(atlasActs('Atlas keeps your questions.')).toEqual(['Atlas keeps']);
    expect(atlasActs('Where Atlas has the data, it answers.')).toEqual(['Atlas has']);
    expect(atlasActs('Their terms don’t allow Atlas to pass their data on.')).toEqual(['Atlas to pass']);
  });
});
