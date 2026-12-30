import { headwayBandEvery, headwayEvery, headwayOrBetter } from '../headwayText';
import { modeLabel, sortModes } from '../modes';
import { countOf } from '../overflowText';
import { PUBLIC_TIER_MAXES } from '../rules/frequency';
import { AGENCY_PAGE_COLUMNS, type AgencyPageColumn, type AgencyPageRoute, type AgencyPageStats, type AgencyPageSummary } from './types';

/** Weekday-midday frequency bands, best first; the last one is routes with no regular midday service. */
/** CIV-4006: one band per map tier (PUBLIC_TIER_MAXES), so the bands can't drift from the map's tiers. */
const LOOSEST_PUBLIC_TIER = PUBLIC_TIER_MAXES[PUBLIC_TIER_MAXES.length - 1];
export const FREQUENCY_BANDS: ReadonlyArray<{ key: string; phrase: string; short: string; test: (m: number) => boolean }> = [
  ...PUBLIC_TIER_MAXES.map((max, i) => i === 0
    ? { key: `b${max}`, phrase: headwayOrBetter(max), short: `≤${max}`, test: (m: number) => m <= max }
    : { key: `b${max}`, phrase: headwayBandEvery(PUBLIC_TIER_MAXES[i - 1] + 1, max), short: `${PUBLIC_TIER_MAXES[i - 1] + 1}–${max}`, test: (m: number) => m <= max }),
  { key: `b${LOOSEST_PUBLIC_TIER}plus`, phrase: `less often than ${headwayEvery(LOOSEST_PUBLIC_TIER)}`, short: `${LOOSEST_PUBLIC_TIER}+`, test: () => true },
];
/** The agency intro's sentence when no route has a regular midday cadence (CIV-965; Ryan's words, CIV-1613). */
export const noMiddayIntroSentence = (routes: number) => (routes === 1 ? 'Its route runs irregularly at midday.' : 'Its routes run irregularly at midday.');
/** CIV-1251 (Ryan, 2026-11-01): the bar's last group counts routes with no midday number, which includes routes with no midday trips. */
export const noMiddayBarSentence = (n: number) => `${countOf(n, 'route runs', 'routes run')} irregularly or not at all at midday`;
/** Ryan, 2026-11-14 (was "Irregular or none"). */
export const NO_MIDDAY_SHORT = 'Irregular or no trips';
/** CIV-6176: opens the area and state pages' line naming the agencies with no regular midday service (noMiddayServiceAgency). */
export const NO_MIDDAY_AGENCIES_LEAD = `${NO_MIDDAY_SHORT} at midday`;

/**
 * At least one route with a regular weekday midday cadence. Area pages and their area files list only these agencies;
 * every agency has its own page either way (CIV-965). The one place this rule is written.
 */
export function hasMiddayService(a: { routes: ReadonlyArray<{ midday: number | null }> }): boolean {
  return a.routes.some(r => r.midday != null);
}

/**
 * CIV-1814 item 15 (Ryan "1", 2026-11-17): an agency with no regular weekday midday service that runs only at rush hour:
 * its routes run in the morning or afternoon peak and nowhere else in the weekday (no midday cadence, no evening or
 * overnight trips). Area and state pages name these in their own line (VRE in Washington, DC and Virginia); their
 * figures and counts stay midday-based (hasMiddayService). The one place this rule is written.
 * CIV-7749: a trip or two outside the peaks isn't regular service, so a column that is Irregular only for those doesn't count (VRE's 1 PM train).
 */
export function rushHourOnlyAgency(a: { routes: ReadonlyArray<Pick<AgencyPageRoute, AgencyPageColumn | 'limited' | 'noRegular' | 'fewTrips'>> }): boolean {
  if (hasMiddayService(a)) return false;
  const periods = new Set<string>();
  for (const r of a.routes) {
    for (const k of AGENCY_PAGE_COLUMNS) {
      if (r[k] != null || r.limited?.includes(k) || (r.noRegular?.includes(k) && !r.fewTrips?.includes(k))) periods.add(k);
    }
  }
  return periods.size > 0 && [...periods].every(k => k === 'am' || k === 'pm');
}

/**
 * An agency with routes but no regular weekday midday service that is not rush-hour-only (those have their own
 * line): area and state pages name these in their own line, as they do rush-hour-only agencies, while their figures
 * and counts stay midday-based (hasMiddayService). An agency with no routes at all is not named. The one place this
 * rule is written.
 */
export function noMiddayServiceAgency(a: { routes: ReadonlyArray<Pick<AgencyPageRoute, AgencyPageColumn | 'midday' | 'limited' | 'noRegular' | 'fewTrips'>> }): boolean {
  return a.routes.length > 0 && !hasMiddayService(a) && !rushHourOnlyAgency(a);
}

/** Route counts per band (same order as FREQUENCY_BANDS), then routes with no midday cadence last. */
export function bandCounts(routes: ReadonlyArray<Pick<AgencyPageRoute, 'midday'>>): number[] {
  const counts = new Array<number>(FREQUENCY_BANDS.length + 1).fill(0);
  for (const r of routes) {
    if (r.midday == null) { counts[FREQUENCY_BANDS.length]++; continue; }
    counts[FREQUENCY_BANDS.findIndex(b => b.test(r.midday!))]++;
  }
  return counts;
}

/** Routes grouped by mode, in the shared mode order, each with its label ("Streetcar"). The agency pages and Live share it. */
export function routesByMode<R extends { mode: number }>(routes: readonly R[]): Array<{ mode: number; label: string; routes: R[] }> {
  return sortModes(new Set(routes.map(r => r.mode)), mode => mode).map(mode => ({ mode, label: modeLabel(mode), routes: routes.filter(r => r.mode === mode) }));
}

export function agencyStats(a: Pick<AgencyPageSummary, 'routes'>): AgencyPageStats {
  return {
    totalRoutes: a.routes.length,
    byMode: routesByMode(a.routes),
  };
}

/** The route with the shortest weekday-midday headway (ties: first listed); null with none. */
export function bestRoute<R extends Pick<AgencyPageRoute, 'midday' | 'name'>>(routes: readonly R[]): { route: R; headway: number } | null {
  let best: { route: R; headway: number } | null = null;
  for (const r of routes) if (r.midday != null && (!best || r.midday < best.headway)) best = { route: r, headway: r.midday };
  return best;
}
