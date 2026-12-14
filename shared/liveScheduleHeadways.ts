import scheduledHeadways from './data/live-scheduled-headways.json' with { type: 'json' };

/**
 * CIV-5648: a Live route's scheduled headway from the published schedule (scripts/live/live-route-setup.ts writes the file),
 * read in one place for the polling and recorder configs; NaN where the file has none.
 */
export const scheduledHeadway = (slug: string, route: string): number =>
  (scheduledHeadways.headways as Record<string, Record<string, number>>)[slug]?.[route] ?? Number.NaN;
