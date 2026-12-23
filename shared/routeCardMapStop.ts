/**
 * CIV-3676 (Ryan, 2026-12-01, picked 1: "Should they not measure the same things"): the route card reads each row's hour bars,
 * headline and times at the same stop as the map. The map grades a stretch at its measuring stop (shared/measuringStop.ts);
 * before this, the card read each row at the row's own last stop, which some of the stretch's buses never reach (KCM 7 toward
 * Downtown Seattle, weekday PM peak: the map grades every 8, the card read every 11 then every 19 at Virginia St & 4th Ave).
 *
 * Only the route card's route (buildCurrentRoute) goes through here; the lists, stop cards, filters, agency pages and
 * prerender keep reading the published row. The stretch, and so its stop, comes from rowStretch only.
 */
import type { ShapeProperties } from './cardTypes';
import { TIME_PERIODS, type PeriodKey } from './config';
import { rowStretch } from './measuringStop';
import { withHourlyHeadways } from './routeReadingFields';

// Overnight is the Night card's own number (the Night Service verdict), not a reading at a stop.
const PERIODS: PeriodKey[] = TIME_PERIODS.map(p => p.key).filter(k => k !== 'overnight');

/**
 * The row as if read at its stretch's measuring stop: cadence, longest wait, steadiness, hour bars, trips by hour, trips in the
 * day and span all come from the stretch, so the card model decides which rows show and how they group from the stretch's
 * numbers. Other fields are untouched. A variant, or a row whose stretch has no row readings (older data), is returned as it is.
 */
export function readCardAtMapStop(p: ShapeProperties): ShapeProperties {
  // CIV-3964 (agency setting originOwnTripRows only): an origin row the agency named reads its own trips, never its stretch's
  // (SFMTA 38 inbound from V.A. Hospital read the whole stretch's Late and Overnight buses at the measuring stop).
  if (p.originRowStays === true) return p;
  const stretch = rowStretch(p);
  const rows = stretch?.rows;
  if (!stretch || !rows) return p;
  const headway = { ...(p.headwayByPeriod ?? {}) };
  const longest = { ...(p.maxGapByPeriod ?? {}) };
  const sustained = { ...(p.headwayByPeriodSustained ?? {}) };
  // CIV-4917: D6's one-gap reading (rowPeriodGap) is measured at the row's own last stop. Where the card reads the period at the
  // map stop, that gap is not one riders there get (KCM 49 weekday late: "with one 40 min gap" at a stop whose longest is 30),
  // so the period's gap words come from the map stop's own longest wait instead.
  const oneGap = { ...(p.rowPeriodGap ?? {}) };
  // CIV-4731: a range in place of Irregular names the waits at the stop the card names, the map stop, in every period: the row's
  // own spread is read on its terminal list, another stop (NJT 27 to Irvington, weekday PM: 7–13 at its first stop, 16–76 at the
  // map stop).
  const spread = { ...(p.periodGapSpread ?? {}) };
  for (const k of PERIODS) { if (rows.gapSpread?.[k] != null) spread[k] = rows.gapSpread[k]; else delete spread[k]; }
  // CIV-4831: the three longest gaps follow the longest gap they belong to.
  const topGaps = { ...(p.periodTopGaps ?? {}) };
  const covered: PeriodKey[] = [];
  for (const k of PERIODS) {
    const cadence = rows.cadence?.[k];
    if (cadence == null) continue;
    covered.push(k);
    headway[k] = cadence;
    if (rows.longestGap?.[k] != null) longest[k] = rows.longestGap[k];
    sustained[k] = (rows.consistent ?? []).includes(k);
    const top = rows.topGaps?.[k];
    if (top) topGaps[k] = top; else delete topGaps[k];
    delete oneGap[k];
  }
  const read: ShapeProperties = {
    ...p,
    headwayByPeriod: headway,
    maxGapByPeriod: longest,
    headwayByPeriodSustained: sustained,
    stretchRowPeriods: covered,
    ...(p.rowPeriodGap ? { rowPeriodGap: oneGap } : {}),
    ...(p.periodGapSpread || rows.gapSpread ? { periodGapSpread: spread } : {}),
    ...(p.periodTopGaps || rows.topGaps ? { periodTopGaps: topGaps } : {}),
    // CIV-4411: CIV-4280's own-wait rule still reads the row's own trips (NJT 165 Saturday to Westwood: own every 30, stretch every 10).
    ...(p.headwayByPeriod ? { ownHeadwayByPeriod: p.headwayByPeriod } : {}),
    ...(p.departuresByHour ? { ownDeparturesByHour: p.departuresByHour } : {}),
    ...(p.periodGapSpread ? { ownPeriodGapSpread: p.periodGapSpread } : {}),
    ...(stretch.departuresByHour ? { departuresByHour: stretch.departuresByHour } : {}),
    ...(typeof stretch.trips === 'number' ? { departuresInDay: stretch.trips } : {}),
    ...(stretch.span ? { departureSpan: stretch.span } : {}),
  };
  return rows.hourly ? withHourlyHeadways(read, rows.hourly) : read;
}
