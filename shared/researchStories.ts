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

/**
 * CIV-5769 (Ryan picked "yes"): the fixed list of story stages, in order, the one source for a story's stage. Each draft in
 * Atlas-Editorial gives its stage (EditorialDraft.stage); a story published into Atlas (src/data/research.ts) is Published.
 * /internal/research filters by these.
 */
export const STORY_STAGES = ['Idea', 'Researching', 'Drafting', 'Ready for review', 'Published', 'Dropped'] as const;
export type StoryStage = (typeof STORY_STAGES)[number];

/** The /research index's intro line, which is also its preview description (wording picks, 2026-12-11: one line for both). */
export const RESEARCH_INDEX_INTRO = 'Maps, stories and data that look closer at transit service.';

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

/** Every published story: the guard test reads these. CIV-5082: none is published yet; each story's words live with it in
 * Atlas-Editorial (site/stories/<slug>/copy.ts) until it is. */
export const RESEARCH_STORIES: readonly ResearchStoryText[] = [];
