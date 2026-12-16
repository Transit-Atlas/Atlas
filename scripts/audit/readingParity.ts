/**
 * CIV-3616 (refactor Phase 0, CIV-3534 §3): where the route card and its hour chart disagree on real routes. For each
 * route, service day, direction and period, a direction whose branches share a trunk shows one "Shared stretch" figure on
 * the card (or its main row's, CIV-995 Q2); each hour of that period on the chart should read the same figure (CIV-3515,
 * CIV-1447 "lists must match the card"), or the hour's own figure on that trunk where it is published (CIV-5314). Returns the disagreeing direction-periods with the hours that differ.
 * CIV-4402: rows are read at the map's stop first (readCardAtMapStop, CIV-3676), as the card shows them, not at each row's end stop.
 *
 * Read-only. Used by the parity baseline test (scripts/__tests__/readingParity.test.ts, over a committed fixture) and by
 * `tsx scripts/audit/reading-parity.mts <agency json>...` over a whole release.
 */
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { PERIOD_KEYS, SPARKLINE_HOURS, periodKeyForHour } from '../../shared/config';
import { toGtfsHour } from '../../shared/rules/periods';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, directionReadings } from '../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../shared/routeCardRoute';
import { readCardAtMapStop } from '../../shared/routeCardMapStop';
import { directionHourly, directionStretch } from '../../shared/measuringStop';
import type { SharedStretchReading } from '../../shared/hourChartModel';
import { shouldShowTrunkSummary, thinHourHeadway } from '../../shared/routeCardTrunk';

export interface ReadingDisagreement {
  /** `<agency> <route> dir <n> <period>`, or `... dir <n> <day> <period>` for Saturday and Sunday */
  key: string;
  routeId: string;
  card: number;
  /** hour -> the chart's value where it differs from the card's */
  hours: Record<number, number>;
}

/**
 * CIV-3853: an hour whose bar differs from the card's number by a settled rule is not a disagreement.
 * - CIV-3515: the card's line has an edge ("every 3 min until 7:27 PM, then every 6"); an hour wholly after `until` shows
 *   the line's "then" wait and one wholly before `from` its "before" wait, both words the card shows.
 * - CIV-1106: a thin hour (a few trips, its own wait at least twice the line's) shows its own wait, e.g. 1 AM's last two
 *   buses read every 30 beside the period's every 13.
 */
function agreesByRule(branches: ShapeProperties[], hour: number, value: number, card: number, shared: SharedStretchReading | null): boolean {
  const hourStart = toGtfsHour(hour) * 60;
  const edge = shared?.edge;
  const line = edge?.until != null && hourStart >= edge.until ? edge.then ?? null
    : edge?.from != null && hourStart + 60 <= edge.from ? edge.before ?? null
      : card;
  if (line != null && value === line) return true;
  return line != null && thinHourHeadway(branches, hour, line) === value;
}

/**
 * CIV-5314: the hour's own figure as published for the shared part, which its bar must read (Ryan's hour rule, CIV-4252 and
 * CIV-4878; supersedes CIV-3515 for hours). Null on data without it, or with under two trips there, where the card's line stands.
 */
function hourOnMain(branches: readonly ShapeProperties[], hour: number): number | null {
  const row = branches.find(b => directionHourly(b));
  return row && (directionStretch(row)?.departuresByHour?.[hour] ?? 2) >= 2 ? directionHourly(row)?.[hour] ?? null : null;
}

/** One agency's route features, every day (a release agency file's `properties`, already normalized). */
/** `checked` (optional) collects every route id the audit compared, agreeing or not, for the test fixture. */
export function cardChartDisagreements(slug: string, features: readonly ShapeProperties[], checked?: Set<string>): ReadingDisagreement[] {
  // CIV-3534 Phase 4: every service day, not only weekdays; each route is read per day, as the card reads one day at a time.
  const byRoute = new Map<string, ShapeProperties[]>();
  for (const p of features) {
    const id = `${String(p.routeId)}\u0000${p.day}`;
    (byRoute.get(id) ?? byRoute.set(id, []).get(id)!).push(readCardAtMapStop(p));
  }
  const out: ReadingDisagreement[] = [];
  for (const [routeDay, feats] of [...byRoute].sort(([a], [b]) => a.localeCompare(b))) {
    const routeId = routeDay.split('\u0000')[0];
    // Weekday keys stay as they were so the baseline carries over; other days name the day.
    const dayTag = feats[0].day === 'Weekday' ? '' : `${feats[0].day} `;
    const name = feats[0].routeShortName || feats[0].routeLongName || routeId;
    const directionsFor = (p: TimePeriod) => routeCardDirectionOrder(feats, p);
    const routeFor = (p: TimePeriod) => { const directions = directionsFor(p); return { routeShortName: directions[0]?.routeShortName ?? null, routeLongName: directions[0]?.routeLongName ?? null, directions }; };
    const groupsFor = (p: TimePeriod) => buildDirectionGroups(routeFor(p), p);
    const readings = directionReadings({ directions: feats, maxHeadway: Infinity, nightView: false, groupsFor, hours: SPARKLINE_HOURS });
    for (const period of PERIOD_KEYS) {
      if (period === 'all') continue;
      let model;
      try {
        model = buildRouteCardModel({ ...routeFor(period), directionGroups: groupsFor(period), period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
      } catch { continue; }
      for (const group of groupsFor(period)) {
        if (group.realTier.length < 2 || !shouldShowTrunkSummary(group.realTier, period)) continue;
        const shown = model.groups.find(g => g.dirId === group.dirId);
        if (!shown) continue;
        checked?.add(routeId);
        const mainValue = shown.rows.find(r => r.feature.stretchRole === 'main')?.display(null).value;
        const card = shown.shared
          ? shown.shared.edgeEvery ?? shown.shared.headway
          : mainValue && !mainValue.isLimited ? mainValue.trunkHeadway ?? mainValue.headway ?? null : null;
        if (card == null) continue;
        const reading = readings.of(group, period);
        const series = reading.byHour;
        const shared = reading.headline;
        const hours: Record<number, number> = {};
        for (const h of SPARKLINE_HOURS) {
          if (periodKeyForHour(h) !== period) continue;
          const v = series[h];
          const own = shared ? hourOnMain(group.realTier, h) : null;
          if (v != null && (own != null ? v !== own : v !== card && !agreesByRule(group.realTier, h, v, card, shared))) hours[h] = v;
        }
        if (Object.keys(hours).length) out.push({ key: `${slug} ${name} dir ${group.dirId} ${dayTag}${period}`, routeId, card, hours });
      }
    }
  }
  return out;
}
