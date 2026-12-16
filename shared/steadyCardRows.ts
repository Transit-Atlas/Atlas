/**
 * CIV-3748 (Ryan, 2026-12-05, "1"): where a route card row says "Irregular" for a part of the day, but that line's own
 * buses come at even times all through it, the card shows a number instead: the longer of its own wait and the route's.
 * The map colours that line at the same number. A line that has no place of its own on the card is not coloured.
 *
 * One source for the card row and the map line (Strategy 2026-12-05: "a route the map colours must have a line on its
 * card showing the same number"): stampSteadyRowHeadways writes the figure onto the line (steadyRowHeadwayByPeriod) once
 * per route-day, from the card's own model; the card shows it and the map filter reads it (tiles: srv_ keys). Both the
 * pipeline's tile build and the app's loader run it through normalizeRouteFilterFeatures, so they cannot disagree.
 * CIV-4269: the same pass marks the lines the map draws faded (partPeriodLineByPeriod, tiles: ppl_; stampPartPeriodLines).
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { PERIOD_KEYS, type PeriodKey } from './config';
import { cardRowLines, cardRowReadings, saysStartOrStop } from './routeListRange';
import { readCardAtMapStop } from './routeCardMapStop';
import { routeFilterColourHeadway } from './routeHeadwayFilter';
import { publicTierOf } from './rules/frequency';
import { routeGroupKey } from './routeGroupKey';
import { withoutWordsOnly } from './wordsOnlyEdge';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The figure a steady row would show, and its line colour at: the slower of its own and the route's; null when none. */
export function steadyRowFigure(row: ShapeProperties, period: PeriodKey): number | null {
  if (row.rowSteadyByPeriod?.[period] !== true) return null;
  const own = row.headwayByPeriod?.[period];
  if (!isNum(own)) return null;
  const route = row.routeFilterHeadwayByPeriod?.[period];
  const figure = isNum(route) ? Math.max(own, route) : own;
  return publicTierOf(figure) != null ? figure : null;
}

/** The card rows of one route-day that read "Irregular" without a steady figure and would show one, each with it. */
export function steadyCardRows(features: readonly ShapeProperties[], period: TimePeriod): Map<ShapeProperties, number> {
  const out = new Map<ShapeProperties, number>();
  if (period === 'all') return out;
  for (const { feature, irregular } of cardRowLines(features, period)) {
    if (!irregular) continue;
    const figure = steadyRowFigure(feature, period as PeriodKey);
    if (figure != null) out.set(feature, figure);
  }
  return out;
}

/**
 * CIV-4269 (settled #934 / D6: a row whose words say when its service starts or stops keeps its number): the card rows of one
 * route-day that show a number with start/stop words ("every 21 min until 12:10 AM"), each with that number, read as the card
 * reads them (at the map's stop). Only numbers on the public scale; never Overnight.
 */
export function startStopCardRows(features: readonly ShapeProperties[], period: TimePeriod): Map<ShapeProperties, number> {
  const out = new Map<ShapeProperties, number>();
  if (period === 'all' || period === 'overnight') return out;
  for (const { feature, value } of cardRowReadings(features, period)) {
    if (value.rowNoRegular || value.edgeText == null || !saysStartOrStop(value.edgeText)) continue;
    const figure = value.shownHeadway;
    if (isNum(figure) && publicTierOf(figure) != null) out.set(feature, figure);
  }
  return out;
}

type Feature = { geometry?: { type?: string } | null; properties?: Record<string, unknown> | null };

/**
 * Stamps steadyRowHeadwayByPeriod on every line that is a card row of its own reading "Irregular" with a steady figure,
 * per route-day and period; clears it everywhere else first, so running it twice gives the same result.
 * CIV-4269: also stamps partPeriodLineByPeriod (stampPartPeriodLines), cleared and rebuilt the same way.
 */
export function stampSteadyRowHeadways(features: readonly Feature[]): void {
  const groups = new Map<string, ShapeProperties[]>();
  for (const f of features) {
    const p = f.properties;
    if (!p) continue;
    delete p.steadyRowHeadwayByPeriod;
    delete p.partPeriodLineByPeriod;
    if (f.geometry?.type !== 'LineString' || p.stopId != null || p.routeId == null || p.routeFilterHeadwayByPeriod == null) continue;
    const row = p as unknown as ShapeProperties;
    const k = `${routeGroupKey(row.routeShortName ?? null, row.routeId)}|${row.day ?? ''}`;
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  for (const lines of groups.values()) {
    // CIV-5314: the card is read here without its words-only edges, so a change of words never moves a line's colour or filter.
    const rows = lines.map(withoutWordsOnly);
    if (rows.some(r => r.rowSteadyByPeriod)) {
      const routeValue = rows[0].routeFilterHeadwayByPeriod;
      for (const period of PERIOD_KEYS) {
        // Only where the route itself has a number on the filter's scale in the period (the count Ryan was shown).
        const rv = routeValue?.[period];
        if (!isNum(rv) || publicTierOf(rv) == null) continue;
        for (const [row, figure] of steadyCardRows(rows, period)) (row.steadyRowHeadwayByPeriod ??= {})[period] = figure;
      }
    }
    stampPartPeriodLines(rows);
    rows.forEach((row, i) => {
      if (row === lines[i]) return;
      if (row.steadyRowHeadwayByPeriod) lines[i].steadyRowHeadwayByPeriod = row.steadyRowHeadwayByPeriod;
      if (row.partPeriodLineByPeriod) lines[i].partPeriodLineByPeriod = row.partPeriodLineByPeriod;
    });
  }
}

/**
 * The map's colour value for a line in a period (routeFilterColourHeadway), null where the map draws no line. Read on a
 * copy, so a tile view cached before the steady-row stamp (normalizeRouteFilterFeatures drops them after it) is never read.
 */
const mapColour = (line: ShapeProperties, period: PeriodKey): number | null => routeFilterColourHeadway({ ...line }, period);

/**
 * A line the map draws nothing for in the period. `runs`: and that runs in it as the card reads it (at the map's stop,
 * readCardAtMapStop), so only route-days a card row could stamp build the card model.
 */
const unlit = (line: ShapeProperties, period: PeriodKey, runs = false): boolean => {
  if (runs) {
    const card = readCardAtMapStop(line);
    if (!isNum(card.headwayByPeriod?.[period]) && !isNum(card.periodCoverageHeadway?.[period])) return false;
  }
  return mapColour(line, period) == null;
};

/**
 * CIV-4269 (Ryan, 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"): marks partPeriodLineByPeriod
 * (tiles: ppl_) on each line whose card row shows a number with start/stop words (startStopCardRows) where the map gives
 * the line no colour value, so the map can draw it faded in no frequency colour. A mark only: no colour value, filter value
 * or number reads it, so no line the map already draws changes and the frequency filter is the same for every route.
 */
function stampPartPeriodLines(rows: ShapeProperties[]): void {
  for (const period of PERIOD_KEYS) {
    if (period === 'overnight' || !rows.some(r => unlit(r, period, true))) continue;
    for (const [row] of startStopCardRows(rows, period)) {
      if (unlit(row, period)) (row.partPeriodLineByPeriod ??= {})[period] = true;
    }
  }
}
