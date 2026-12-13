/**
 * CIV-3754 (Ryan, 2026-12-02, Option 1: "we should do option 1 for now but change it so the time is under the chart hten the
 * branches/destinations under that"): the route card's full-day charts split by service pattern. Reads the
 * `runningTimePatterns` block the pipeline publishes beside `runningTimes` in each agency's JSON; nothing extra is fetched.
 *
 * Frequency: each hour's bar stacks every pattern's departures (GO KI westbound: Union to Bramalea, Mount Pleasant,
 * Georgetown, Kitchener). Trip time: each hour's longest trip, split where the shorter patterns end. Both charts and their
 * legends run outward from the direction's first station (Ryan: "Well outward from the first station").
 */
import { SPARKLINE_HOURS } from '../../shared/config';
import { addTripsToWait, hourlyCombinedWait } from '../../shared/combinedService';
import { branchStackColor } from '../../shared/colors';
import { nameCase } from '../../shared/nameCase';
import type { TripTimeSeries } from './tripTime';
import { minutesPerTrip } from '../../shared/hourWait';

/** One direction and day as published: `p` the patterns, `s` each hour's longest trip as [pattern index, minutes] pieces. */
interface PublishedPatterns {
  p?: { f: string; t: string; r: number; n?: Record<string, number>; m?: Record<string, number> }[];
  s?: Record<string, [number, number][]>;
}

export type PublishedRunningTimePatterns = Record<string, PublishedPatterns> | undefined;


export type LegendEntry = { label: string; color: string };

export interface PatternCharts {
  /** The frequency chart's bars: every pattern's departures together. */
  byHour: Record<number, number | null>;
  /** Each hour's bar split by pattern, from the first station outward (bottom first). */
  stackedByHour: Record<number, { label: string; headway: number; color: string }[]>;
  freqLegend: LegendEntry[];
  /** Each hour's longest trip split into the stretches of line it covers, bottom first. */
  tripStack: Record<number, { label: string; color: string; minutes: number }[]>;
  tripTime: TripTimeSeries;
  tripLegend: LegendEntry[];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** The first of `routeIds` with two or more published patterns for this direction and day, as the full-day charts read them. */
export function patternChartsFor(
  published: PublishedRunningTimePatterns,
  routeIds: readonly string[],
  directionId: number,
  day: string,
): PatternCharts | null {
  if (!published) return null;
  const entry = routeIds.map(id => published[`${id}::${directionId}::${day}`]).find(e => (e?.p?.length ?? 0) >= 2);
  if (!entry?.p) return null;
  const patterns = entry.p;
  const outbound = patterns.every(p => p.f === patterns[0].f);
  // Stop names as the card shows them: cased only when the feed sent capitals (OC Transpo's "ELMVALE").
  const outer = (i: number) => nameCase(outbound ? patterns[i].t : patterns[i].f, 'stop');
  // How far a pattern reaches: its typical trip time. The line order runs from the first station outward.
  const reach = patterns.map(p => median(Object.values(p.m ?? {})));
  const fromTerminal = patterns.map((_, i) => i).sort((a, b) => reach[a] - reach[b]);
  const lineOrder = outbound ? fromTerminal : [...fromTerminal].reverse();
  // Every pattern its own part and colour; none are lumped together (Ryan: "I never asked for \"other patterns\"").
  const colorOf = (i: number) => branchStackColor(patterns[i].r);
  // The card's own row wording: "to Kitchener GO" outward, "from Kitchener GO" toward the shared terminal.
  const freqLabel = (i: number) => `${outbound ? 'to' : 'from'} ${outer(i)}`;

  const byHour: PatternCharts['byHour'] = {};
  const stackedByHour: PatternCharts['stackedByHour'] = {};
  for (const h of SPARKLINE_HOURS) {
    const segs: PatternCharts['stackedByHour'][number] = [];
    for (const i of lineOrder) {
      const trips = patterns[i].n?.[String(h)];
      if (!trips) continue;
      const same = segs.find(seg => seg.label === freqLabel(i));
      if (same) same.headway = addTripsToWait(same.headway, trips);
      else segs.push({ label: freqLabel(i), headway: minutesPerTrip(trips), color: colorOf(i) });
    }
    byHour[h] = hourlyCombinedWait(segs.map(seg => seg.headway));
    if (segs.length) stackedByHour[h] = segs;
  }
  const freqLegend = dedupe(lineOrder.filter(i => Object.values(patterns[i].n ?? {}).some(Boolean)).map(i => ({ label: freqLabel(i), color: colorOf(i) })));

  // Trip time: the published pieces run from the shared terminal outward; each is the time a pattern's trip adds past the
  // end before it, in that pattern's colour and named as in the frequency key. Ryan turned down naming the stretch by its
  // two ends, as "Bramalea GO to Mount Pleasant GO" ("there is a 'bramlea to mount pleasant' service??? what") and as
  // "Between X and Y" ("nor did I ask for the word \"between\" to be used here").
  const tripStack: PatternCharts['tripStack'] = {};
  const tripHours: Record<number, number> = {};
  const legend = new Map<number, LegendEntry & { at: number }>();
  for (const h of SPARKLINE_HOURS) {
    const raw = entry.s?.[String(h)];
    if (!raw?.length) continue;
    const pieces = raw.map(([i, minutes]) => ({ i, label: freqLabel(i), color: colorOf(i), minutes, at: lineOrder.indexOf(i) }));
    const ordered = outbound ? pieces : [...pieces].reverse();
    tripStack[h] = ordered.map(({ label, color, minutes }) => ({ label, color, minutes }));
    tripHours[h] = pieces.reduce((n, piece) => n + piece.minutes, 0);
    for (const piece of ordered) legend.set(piece.i, { label: piece.label, color: piece.color, at: piece.at });
  }
  const tripLegend = [...legend.values()].sort((a, b) => a.at - b.at).map(({ label, color }) => ({ label, color }));
  return { byHour, stackedByHour, freqLegend, tripStack, tripTime: { byHour: tripHours }, tripLegend };
}

function dedupe(items: LegendEntry[]): LegendEntry[] {
  return Array.from(new Map(items.map(item => [item.label, item])).values());
}
