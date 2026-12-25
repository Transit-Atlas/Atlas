/**
 * CIV-7341: routes that run through the night on only part of the line. The map marks most itself (RouteSummary.nightPartOfRoute). These
 * are graded as whole routes, because the pipeline's night rule leaves out a tail with no night buses, and their agencies' own
 * timetables (read 2026-12-25) show stops on the main line waiting hours at night. Named one by one: the same sign in the data is wrong for
 * San Francisco's 38, New York's Q50, Cleveland's 51 and Baltimore's CityLink Gold, whose main lines are served all night.
 * nightPartOfRoute-7341.test.ts fails once the pipeline marks such a route itself; the list goes then.
 */
import type { RouteSummary } from '../shared/mcpStore';

export const NIGHT_PART_OF_ROUTE: Readonly<Record<string, readonly string[]>> = {
  kingcountymetro: ['4'],
  cta: ['79'],
  octranspo: ['39'],
  lacmta: ['51', '111'],
  gcrta: ['19-19A-19B'],
};

/** Whether a graded route's night figure holds on only part of it. */
export const nightHoldsOnPart = (slug: string, r: Pick<RouteSummary, 'name' | 'night' | 'nightPartOfRoute'>): boolean =>
  r.night != null && (r.nightPartOfRoute === true || NIGHT_PART_OF_ROUTE[slug]?.includes(r.name) === true);
