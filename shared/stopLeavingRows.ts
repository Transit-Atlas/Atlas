/**
 * CIV-7591 (Strategy, 2026-12-26: "when leaving out ending buses would make a number lower, keep today's number" and "where the number
 * doesn't change, keep today's words, unless the time they name is a bus nobody can board"): the stop card's rows read from the buses that
 * leave, set beside the same rows read from every bus that comes. Read last, on the number and words a row ends up with, whichever reading gave them.
 */
import { clockTime } from './timeText';
import { frequencyText } from './frequencyDisplay';
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { stopRowHeadway, stopRowRangeLow, type StopBranch } from './stopRowFigures';
import type { StopRoute } from './stopRoutes';

const CLOCKS = /\d{1,2}(?::\d{2})? [AP]M/g;
/** One pace and one time ("every 40 min until 5:50 PM"): the only words whose number can be changed and stay true. */
const ONE_PACE = /^every \d+ min (?:from|until) \d{1,2}(?::\d{2})? [AP]M$/;

/** The number a row shows, bare or in its words, and its low end where it shows a range. */
function shownNumber(b: StopBranch, period: TimePeriod): { low: number; top: number } | null {
  const named = /every (\d+)/.exec(b.periodText ?? '');
  const top = named ? Number(named[1]) : stopRowHeadway(b, period);
  if (top == null) return null;
  return { low: Math.round(b.periodText ? top : stopRowRangeLow(b, period) ?? top), top: Math.round(top) };
}

/** The clock times of the first and last of a row's own buses that leave the stop, over the row's paths there. */
function boardableTimes(features: readonly ShapeProperties[], b: StopBranch, stopIds: ReadonlySet<string>, period: TimePeriod): Set<string> {
  const out = new Set<string>();
  for (const p of features) {
    if ((p.directionId ?? 0) !== b.directionId || (p.headsign ?? null) !== b.headsign) continue;
    for (const id of stopIds) {
      const span = p.stopLeavingValues?.[id]?.edges?.[period as PeriodKey] ?? p.stopPeriodEdges?.[id]?.[period as PeriodKey];
      if (span && span[2] > 0) { out.add(clockTime(span[0])); out.add(clockTime(span[1])); }
    }
  }
  return out;
}

function keptRow(now: StopBranch, was: StopBranch, period: TimePeriod, boardable: () => Set<string>): StopBranch {
  const n = shownNumber(now, period), w = shownNumber(was, period);
  if (n == null || w == null) return now;
  const wasTimes = was.periodText?.match(CLOCKS) ?? [];
  const wasTimeHolds = () => wasTimes.every(t => boardable().has(t));
  if (n.top < w.top || n.low < w.low) {
    // Today's number, with the start or end of the buses that leave.
    if (now.periodText && ONE_PACE.test(now.periodText) && w.low === w.top) {
      const { estimatedMinutes: _was, ...row } = was;
      return { ...row, periodText: now.periodText.replace(/every \d+ min/, frequencyText(w.top)), ...(now.estimatedMinutes ? { estimatedMinutes: now.estimatedMinutes } : {}), ...(was.periodText ? {} : { wordsAddTime: true as const }) };
    }
    if (wasTimeHolds()) return was;
    const { periodText: _words, estimatedMinutes: _est, poolsWithWords: _pools, wordsAddTime: _adds, rangeLow: _low, ...row } = was;
    return { ...row, rowHeadway: w.top, ownTripsAtStop: true };
  }
  return n.top === w.top && n.low === w.low && wasTimes.length > 0 && was.periodText !== now.periodText && wasTimeHolds() ? was : now;
}

/** `now` (the buses that leave) with today's number or words (`was`, every bus) in each row the two rules keep. */
export function keepTodaysNumbers(
  now: StopRoute[], was: readonly StopRoute[], period: TimePeriod,
  featuresOf: (slug: string, routeKey: string) => readonly ShapeProperties[], stopIdsOf: (slug: string) => ReadonlySet<string>,
): StopRoute[] {
  const rowsWere = new Map(was.flatMap(r => r.branches.map(b => [`${r.agencySlug}|${r.shortName}|${b.directionId}|${b.headsign}`, b] as const)));
  return now.map(r => ({
    ...r,
    branches: r.branches.map(b => {
      const before = rowsWere.get(`${r.agencySlug}|${r.shortName}|${b.directionId}|${b.headsign}`), slug = r.agencySlug ?? '';
      return before ? keptRow(b, before, period, () => boardableTimes(featuresOf(slug, b.rKey), b, stopIdsOf(slug), period)) : b;
    }),
  }));
}

/** The layers with every bus counted: the same data without the figures of the buses that leave. Null where no route here on the day has any, so nothing changes. */
export function layersWithEveryBus(
  layers: Record<string, GeoJSON.FeatureCollection>, routesByAgency: Record<string, ReadonlySet<string>>, siblingIdsByAgency: Record<string, ReadonlySet<string>>, day: string,
): Record<string, GeoJSON.FeatureCollection> | null {
  let any = false;
  const out = Object.fromEntries(Object.entries(layers).map(([slug, fc]) => [slug, { ...fc, features: fc.features.map(f => {
    const p = f.properties as unknown as ShapeProperties;
    if (!p?.stopLeavingValues || (p.day !== undefined && p.day !== day) || !routesByAgency[slug]?.has(p.routeId ?? '') || ![...siblingIdsByAgency[slug] ?? []].some(id => p.stopLeavingValues![id])) return f;
    any = true;
    return { ...f, properties: { ...f.properties, stopLeavingValues: undefined } };
  }) }]));
  return any ? out : null;
}
