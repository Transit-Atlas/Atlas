import type { LucideIcon } from 'lucide-react';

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
   * show it (CIV-1206).
   */
  picture: string;
  /** The picture's file type: 'svg' unless it is a photo ('png'). */
  pictureExt?: 'svg' | 'png';
}

/** Every research page, in the /research index's order. A new page is added here and shows up on both pages. */
// CIV-5082: Overnight service, Frequent service and Free child fares went back to drafts in Atlas-Editorial (Ryan's pick,
// CIV-5145); a story published again gets its entry here (scripts/ops/publish-story.mjs lists the step).
export const RESEARCH: readonly ResearchEntry[] = [];

/** The newest research, newest first. */
export function newestResearch(count: number, entries: readonly ResearchEntry[] = RESEARCH): ResearchEntry[] {
  return [...entries].sort((a, b) => b.published.localeCompare(a.published)).slice(0, count);
}
