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
 *
 * CIV-7730: the release build saves both kinds of mark in the agency's file (pipeline/saveCardMarks.ts), so a browser no longer
 * works them out on every visit (TTC took 2 seconds). Saved marks win until the next refresh, so a card and its map line always
 * come from one build (Strategy, 2026-12-27).
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { PERIOD_KEYS, type PeriodKey } from './config';
import { saysStartOrStop } from './headwayText';
import { cardRowLines, cardRowReadings } from './routeListRange';
import { readCardAtMapStop } from './routeCardMapStop';
import { routeFilterColourHeadway } from './routeHeadwayFilter';
import { publicTierOf } from './rules/frequency';
import { routeGroupKey } from './routeGroupKey';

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
  for (const { feature, value } of cardRowReadings(features, period, true)) {
    if (value.rowNoRegular || value.edgeText == null || !saysStartOrStop(value.edgeText)) continue;
    const figure = value.shownHeadway;
    if (isNum(figure) && publicTierOf(figure) != null) out.set(feature, figure);
  }
  return out;
}

type Feature = { geometry?: { type?: string } | null; properties?: Record<string, unknown> | null };

/**
 * The version of the saved marks. Raise it when a change removes a steady number or makes one longer: the old number would
 * overstate service, and a new version makes every reader work the marks out again until the next refresh, except the map tiles,
 * which keep the old ones until then. Any other difference waits for the refresh. The all-agency dry run fails when this was
 * needed and not done (scripts/audit/savedMarksCheck.ts).
 */
export const CARD_MARKS_VERSION = 1;

/** The marks a release build saves on a line. */
export const CARD_MARKS = ['steadyRowHeadwayByPeriod', 'partPeriodLineByPeriod'] as const;

/**
 * CIV-8093: a line's properties without what the release build saves on it. The marks are worked out from the rest of the file, so they
 * say nothing about whether its timetable changed: the release check read every agency as changed the day they were first saved.
 */
export function withoutSavedMarks(properties: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...properties };
  for (const field of [...CARD_MARKS, 'cardMarksVersion']) delete rest[field];
  return rest;
}

/** Drops the note that a file's marks were saved, so this code works them out itself: for the build, and audits of the code. */
export function forgetSavedMarks(features: readonly Feature[]): void {
  for (const f of features) if (f.properties) delete f.properties.cardMarksVersion;
}

/**
 * Stamps steadyRowHeadwayByPeriod on every line that is a card row of its own reading "Irregular" with a steady figure,
 * per route-day and period; clears it everywhere else first, so running it twice gives the same result.
 * CIV-4269: also stamps partPeriodLineByPeriod (stampPartPeriodLines), cleared and rebuilt the same way.
 * CIV-7730: a route-day whose lines all carry this code's CARD_MARKS_VERSION keeps its saved marks, none included.
 */
export function stampSteadyRowHeadways(features: readonly Feature[]): void {
  const groups = new Map<string, ShapeProperties[]>();
  for (const f of features) {
    const p = f.properties;
    if (!p) continue;
    if (f.geometry?.type !== 'LineString' || p.stopId != null || p.routeId == null || p.routeFilterHeadwayByPeriod == null) {
      clearMarks(p);
      continue;
    }
    const row = p as unknown as ShapeProperties;
    const k = `${routeGroupKey(row.routeShortName ?? null, row.routeId)}|${row.day ?? ''}`;
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  for (const rows of groups.values()) {
    if (rows.every(r => r.cardMarksVersion === CARD_MARKS_VERSION)) continue;
    for (const r of rows) clearMarks(r);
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
  }
}

function clearMarks(p: Pick<ShapeProperties, 'steadyRowHeadwayByPeriod' | 'partPeriodLineByPeriod' | 'cardMarksVersion'>): void {
  delete p.steadyRowHeadwayByPeriod;
  delete p.partPeriodLineByPeriod;
  delete p.cardMarksVersion;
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
