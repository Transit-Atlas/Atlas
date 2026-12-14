import { Clock, type LucideIcon } from 'lucide-react';
import { FEATURES } from '../../shared/config';
import { SCHEDULES_HOLD_STORY, type ResearchStoryText } from '../../shared/researchStories';

/** One piece of Atlas research: the /research index lists them all, and the About page's "Explore our research" the newest (CIV-1205). */
export interface ResearchEntry {
  href: string;
  Icon: LucideIcon;
  /** The small label naming its kind of page (CIV-1167, Ryan's "Sure"). */
  kind: 'Map' | 'Story' | 'Data';
  title: string;
  body: string;
  /** The card's link text, Ryan's wording per card (CIV-1205). */
  linkText: string;
  /** When it was published (YYYY-MM-DD), for "newest first". */
  published: string;
  /**
   * Its share picture, as `${picture}-light.${pictureExt}` and `${picture}-dark.${pictureExt}` (CIV-1167): the About page's story tiles
   * show it (CIV-1206). A story with no share picture has none, and its tile shows none.
   */
  picture?: string;
  /** The picture's file type: 'svg' unless it is a photo ('png'). */
  pictureExt?: 'svg' | 'png';
}

/** A card's words and address, from the story's one entry (shared/researchStories.ts, CIV-1629). */
function card(story: ResearchStoryText): Pick<ResearchEntry, 'href' | 'title' | 'body' | 'linkText'> {
  return { href: story.path, title: story.cardTitle, body: story.cardBody, linkText: story.cardLink };
}

/** Every research page, in the /research index's order. A new page is added here and shows up on both pages. */
// CIV-5082: Overnight service, Frequent service and Free child fares went back to drafts in Atlas-Editorial (Ryan's pick,
// CIV-5145); a story published again gets its entry here (scripts/ops/publish-story.mjs lists the step).
export const RESEARCH: readonly ResearchEntry[] = [
  {
    ...card(SCHEDULES_HOLD_STORY),
    Icon: Clock,
    kind: 'Story',
    published: '2026-12-12',
  },
];

/** The newest research, newest first. */
export function newestResearch(count: number, entries: readonly ResearchEntry[] = RESEARCH): ResearchEntry[] {
  return [...entries].sort((a, b) => b.published.localeCompare(a.published)).slice(0, count);
}

/**
 * CIV-5333 (Atlas-Internal#1666): whether pages link to the research index (the header and footer "Research" links,
 * About's "Explore Research" button and its research section): only where the research pages show and there is a story
 * to list, so no link opens an empty index. The one place this is decided.
 */
export function showResearchLinks(entries: readonly ResearchEntry[] = RESEARCH): boolean {
  return FEATURES.researchApps && entries.length > 0;
}
