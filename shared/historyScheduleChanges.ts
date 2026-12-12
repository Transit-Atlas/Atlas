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
  mbta: { sinceYear: 2023, anchorMmdd: 900 },
};

/** How far a refDate (YYYYMMDD) sits from the anchor, in month-day units within its year. */
export function anchorDistance(refDate: string, anchorMmdd: number): number {
  return Math.abs(Number(refDate.slice(4, 8)) - anchorMmdd);
}
