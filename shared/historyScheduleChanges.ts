/**
 * CIV-5110: agencies whose History keeps a reading at every schedule change, not only one a year.
 *
 * For an agency listed here, each year from `sinceYear` keeps every sidecar period. The one nearest `anchorMmdd`
 * (month*100 + day) stays the year's reading (the map, the year slider and network_history are unchanged); the others
 * are published on the route as `scheduleChanges`. The MCP's route_history lists them first (Ryan, 2026-12-12: "This
 * is a pilot so I suppose MCP first then"); the History page reads the same saves in CIV-5227.
 */
export interface ScheduleChangeHistory {
  /** The first year whose extra periods are kept. */
  sinceYear: number;
  /** The date each year's main reading sits nearest (MMDD as a number, e.g. 900 for the start of September). */
  anchorMmdd: number;
}

export const HISTORY_EVERY_SCHEDULE_CHANGE: Readonly<Record<string, ScheduleChangeHistory>> = {
  // MBTA's fall schedule is the yearly reading (CIV-3743); its 4 ratings a year since Winter 2023 are the pilot.
  // From 2022: the Winter 2023 rating is read in December 2022, and a period's year is its reading date's.
  mbta: { sinceYear: 2022, anchorMmdd: 900 },
  // CIV-5876: Spokane Transit's History+ (Ryan, 2026-12-15): every STA schedule since 2024 (January, May and September,
  // plus August and November 2025); the September schedule stays the year's reading.
  spokane: { sinceYear: 2024, anchorMmdd: 1000 },
};

/** How far a refDate (YYYYMMDD) sits from the anchor, in month-day units within its year. */
export function anchorDistance(refDate: string, anchorMmdd: number): number {
  return Math.abs(Number(refDate.slice(4, 8)) - anchorMmdd);
}

/** The day History read a reading (YYYYMMDD as a number; 0 when it has none). */
const readOn = (s: { v2?: { refDate?: string } }): number => Number(s.v2?.refDate ?? 0);

/**
 * CIV-5110, CIV-5227: a route's yearly readings plus its extra schedule-change readings (agencies in
 * HISTORY_EVERY_SCHEDULE_CHANGE), oldest first: by year, then the day History read each one, so a year's readings sit in
 * date order. The one reader of `scheduleChanges`: the MCP's route_history and the History page both read through it.
 */
export function withScheduleChanges<S extends { year: number }>(route: { snapshots: S[]; scheduleChanges?: S[] }): S[] {
  if (!route.scheduleChanges?.length) return route.snapshots;
  return [...route.snapshots, ...route.scheduleChanges]
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.year - b.s.year || readOn(a.s as { v2?: { refDate?: string } }) - readOn(b.s as { v2?: { refDate?: string } }) || a.i - b.i)
    .map(({ s }) => s);
}
