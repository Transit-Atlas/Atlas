/**
 * Every research story's text, one entry each (CIV-1629; Ryan, 2026-11-15: "Do we need to refactor each story bc each has
 * like a title and a social title and a card description and a on the page description etc etc etc", option 1).
 *
 * The /research card, the page's heading and intro, the browser tab, the link preview and the share picture's alt text all
 * read an entry here, so a story's words sit side by side and are typed once. They may still differ in wording. The page
 * code, src/data/research.ts (the cards) and shared/seo.ts read these (CIV-5082: a draft's words live with it in Atlas-Editorial); a test fails if any of
 * these texts is typed anywhere else (src/content/__tests__/researchStories.test.ts). Kept free of React and import.meta
 * so the SEO table and the prerender can load it.
 */

import { FEATURE_ROUTES } from './config';
import { PRODUCT_NAMES, tabTitle } from './pageNames';
import { titleCase } from './titleCase';

export interface ResearchStoryText {
  /** The page's address. */
  path: string;
  /** The /research card: its title, its line of text and its link (Ryan's wording per card, CIV-1205). */
  cardTitle: string;
  cardBody: string;
  cardLink: string;
  /** The page's heading (a map view's info panel heading). */
  heading: string;
  /** The paragraphs under the heading, given the page's live counts; a map view has none. */
  intro?: (counts: Record<string, number>) => string[];
  /** The browser tab, which is also the link preview's title (shared/seo.ts). */
  tabTitle: string;
  /** The search and link preview description. */
  description: string;
  /** The share picture's alt text, where the story has a share picture. */
  shareImageAlt?: string;
  /** Sentences that cite a source, in order: the text before the link, the link's words, its address and the text after. */
  sources?: readonly LinkedSentence[];
}

/** A sentence with one link in it: before + link + after, read as one sentence. */
export interface LinkedSentence {
  before: string;
  link: string;
  href: string;
  after: string;
}

const SCHEDULES_HOLD_HEADING = 'Schedules mostly hold';
const SCHEDULES_HOLD_CARD_BODY = `Someone who turns up without checking the time waits less than a minute longer than the schedule promises, across 12 of the agencies ${PRODUCT_NAMES.live} records.`;

/** CIV-5482: Ryan's word-for-word OK on the text. The card line is also the search and link preview description. */
export const SCHEDULES_HOLD_STORY: ResearchStoryText = {
  path: FEATURE_ROUTES.schedulesHold,
  cardTitle: SCHEDULES_HOLD_HEADING,
  cardBody: SCHEDULES_HOLD_CARD_BODY,
  cardLink: 'Read the findings',
  heading: SCHEDULES_HOLD_HEADING,
  tabTitle: tabTitle(titleCase(SCHEDULES_HOLD_HEADING)),
  description: SCHEDULES_HOLD_CARD_BODY,
};

/** Every published story: the guard test reads these. A draft's words live with it in Atlas-Editorial
 * (site/stories/<slug>/copy.ts) until it is published. */
export const RESEARCH_STORIES: readonly ResearchStoryText[] = [SCHEDULES_HOLD_STORY];
