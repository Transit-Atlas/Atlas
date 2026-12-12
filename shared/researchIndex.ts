/**
 * CIV-4897 (Ryan, 2026-12-09: "Should we put more of those research/scans of atlas agencies we did into the research area",
 * then "locally for now"): every Atlas study, for the /research index's full list on the dev server. Built from Strategy's
 * shortlist on CIV-4897. A study with a page links to it; the rest are listed with no link until they have one. Each date
 * is the date of the figures the page or study shows.
 *
 * CIV-4900 (Ryan picked 1): the two fare studies are listed as data pages. The low-income fares study stays out: it is
 * about who qualifies and how to apply, which Research never says. The Sunday drop (CIV-1555) is folded into the Weekday to
 * Sunday page rather than listed on its own.
 */
import { FEATURE_ROUTES } from './config';
import { headwayOrBetter } from './headwayText';
import { FREQUENT_SERVICE_TITLE } from './frequentService';
import { FALLOFF_STORY, FREE_CHILD_FARES_STORY, OVERNIGHT_STORY, AIRPORT_STORY_DRAFT, LATE_STORY_DRAFT, WAIT_BANDS_DRAFT, FREQUENT_MEANS_DRAFT, FARE_BUYS_DRAFT, FARE_FREE_DRAFT } from './researchStories';

import { PRODUCT_NAMES } from './pageNames';
export interface ResearchIndexEntry {
  title: string;
  /** One line on what it found or shows. */
  line: string;
  /** YYYY-MM-DD: the date of its figures. */
  date: string;
  /** Its page, when it has one. */
  href?: string;
}

export const RESEARCH_INDEX: readonly ResearchIndexEntry[] = [
  { title: OVERNIGHT_STORY.cardTitle, line: OVERNIGHT_STORY.cardBody, date: '2026-08-15', href: OVERNIGHT_STORY.path },
  { title: FREQUENT_SERVICE_TITLE, line: `Where buses and trains come ${headwayOrBetter(15)}, as a map and a story.`, date: '2026-09-17', href: FEATURE_ROUTES.frequentService.story },
  { title: FALLOFF_STORY.heading, line: FALLOFF_STORY.description, date: '2026-11-22', href: FALLOFF_STORY.path },
  { title: FREE_CHILD_FARES_STORY.cardTitle, line: FREE_CHILD_FARES_STORY.cardBody, date: '2026-10-11', href: FREE_CHILD_FARES_STORY.path },
  { title: 'Bustang connections', line: 'Where Colorado’s statewide buses meet local transit, checked against Atlas.', date: '2026-11-15', href: FEATURE_ROUTES.bustangConnections },
  { title: AIRPORT_STORY_DRAFT.cardTitle, line: 'How often transit leaves each airport for downtown.', date: '2026-11-14', href: AIRPORT_STORY_DRAFT.path },
  { title: LATE_STORY_DRAFT.cardTitle, line: LATE_STORY_DRAFT.cardBody, date: '2026-12-09', href: LATE_STORY_DRAFT.path },
  { title: WAIT_BANDS_DRAFT.cardTitle, line: WAIT_BANDS_DRAFT.cardBody, date: '2026-12-09', href: WAIT_BANDS_DRAFT.path },
  { title: FREQUENT_MEANS_DRAFT.cardTitle, line: FREQUENT_MEANS_DRAFT.cardBody, date: '2026-12-09', href: FREQUENT_MEANS_DRAFT.path },
  { title: FARE_BUYS_DRAFT.cardTitle, line: FARE_BUYS_DRAFT.cardBody, date: '2026-12-09', href: FARE_BUYS_DRAFT.path },
  { title: FARE_FREE_DRAFT.cardTitle, line: FARE_FREE_DRAFT.cardBody, date: '2026-12-09', href: FARE_FREE_DRAFT.path },
  { title: 'Who lives near frequent transit', line: `The share of people in Canada’s and the US’s metro areas within a 10 min walk of service ${headwayOrBetter(15)}.`, date: '2026-09-19' },
  { title: 'Where routes fall behind', line: `How TTC 504 and 511 ran against their schedules, from ${PRODUCT_NAMES.live}’s recordings.`, date: '2026-10-14' },
  { title: 'Transfer rules across agencies', line: 'How transfer rules compare across agencies.', date: '2026-10-01' },
  { title: 'On-demand service and GTFS-Flex', line: 'Which agencies publish their on-demand zones as data.', date: '2026-09-24' },
  { title: 'Does Atlas match the agency’s schedule?', line: '80 routes at 20 agencies checked against a fresh read of each schedule: all 80 matched.', date: '2026-09-26' },
  { title: 'TTC streetcar stop spacing', line: 'How far apart the stops are on each TTC streetcar route.', date: '2026-04-15' },
  { title: 'What frequency research says', line: 'What published studies say about how often transit needs to come.', date: '2026-11-15' },
];

/** The full list, newest first. */
export const researchIndexNewestFirst = (entries: readonly ResearchIndexEntry[] = RESEARCH_INDEX): ResearchIndexEntry[] =>
  [...entries].sort((a, b) => b.date.localeCompare(a.date));
