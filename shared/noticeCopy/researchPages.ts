/**
 * CIV-4897 (dev-only research data pages, for Ryan to pick from): the words of their tables, switchers and search boxes,
 * in one place (TEXT.md: no UI label typed into a component). Page text and intros stay in shared/researchStories.ts.
 */
import { headwayOrBetter } from '../headwayText';
import { searchPlaceholder } from './emptyStates';

export const RESEARCH_PAGE_COPY = {
  /** The /research index's dev-only list of every study. */
  everyStudy: 'Every Study',
  agencySearch: searchPlaceholder('an agency'),
  columns: {
    agency: 'Agency',
    country: 'Country',
    source: 'Source',
    sourceLink: 'Its page',
    agencies: 'Agencies',
    count: 'Count',
    routes: 'Routes',
  },
  waitBands: {
    day: 'Day',
    timeOfDay: 'Time of day',
    routeKm: 'Route-km',
    frequent: `${headwayOrBetter(15).charAt(0).toUpperCase()}${headwayOrBetter(15).slice(1)}`,
    countryFrequent: (country: string) => `${country}: ${headwayOrBetter(15)}`,
  },
  late: { rule: 'Its rule, in its words' },
  frequentMeans: { word: 'Its word', howOften: 'How often', when: 'When' },
  fareBuys: {
    fare: 'Adult single fare',
    cap: 'Fare cap',
    capStated: 'Yes',
    surveyedOn: 'Surveyed on',
    anyFrequent: `With any route ${headwayOrBetter(15)}`,
    weekHours: 'Median hours a week served',
    free: 'Free',
  },
  fareFree: {
    fare: 'Fare',
    service: 'Service',
    shareFrequent: `Routes ${headwayOrBetter(15)}, midday`,
    typicalWait: 'Typical midday wait',
    surveyedOn: 'Fare surveyed on',
    groupShare: `Average share of routes ${headwayOrBetter(15)}, midday`,
    medianWait: 'Median midday wait',
  },
} as const;
