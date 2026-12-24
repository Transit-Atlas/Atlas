// Part of scripts/live/live-segment-delay.ts (CIV-4098): v3-runtime. Runs when the entry imports it; code moved verbatim.
import { haversineM } from '../../../shared/shapeProjection.js';
import { bandForHour, type Pattern, type TimeBand } from '../../../shared/segmentDelay.js';
import { tripTimeSec } from '../../../shared/liveSpeed.js';
import { keepGoodDays, runTimeStat, type RunTimeRow } from '../../../shared/routeMetrics.js';
import { branchPatterns, mainStretchStops, regularPatterns, reliableStretch } from '../../../shared/mainStretch.js';
import { PIECE_PARAMS } from '../../../pipeline/pieceParams.js';
import { LIVE_DASHBOARD_UNCERTAIN_START } from '../../../shared/liveDashboard.js';
import { AGENCY, ROUTE } from './setup.js';
import { patterns, tripsPerShape } from './gtfs.js';
import { runTimes, stretchRuns } from './runs.js';
import { busiest } from './headways.js';
import { BANDS, inGoodDays, inWindow, orderIndex, stopInfo } from './v3-core.js';

// Running time (end to end) against the timetable, by time of day and direction.
// Only trips on each direction's main pattern: short turns and other partial patterns have a different length and would blur the typical time.
const mainPatternId = new Map<number, string>();
for (const p of busiest) if (!mainPatternId.has(p.directionId)) mainPatternId.set(p.directionId, p.id);
const mainPatternRunTimes = runTimes.filter(r => mainPatternId.get(r.directionId) === r.patternId);
// Run time over each direction's main stretch (the stops every regular pattern serves, so short turns count too),
// trimmed at either end to stops whose departures are measured reliably, against the timetable over the same stops.
const stretchInfo: Record<string, { fromStopId: string; toStopId: string; fromName: string; toName: string; stops: number; routeStops: number; fullRoute: boolean; mainPatternTrips: number; trips: number }> = {};
export const mainRunTimes: RunTimeRow[] = [];
/** Run time between two stops for every run that left the first and reached the second, against the timetable there. */
function runTimesBetween(d: number, a: string, b: string, onlyPatterns?: ReadonlySet<string>): RunTimeRow[] {
  const out: RunTimeRow[] = [];
  for (const r of stretchRuns.filter(x => x.directionId === d && (!onlyPatterns || onlyPatterns.has(x.patternId)))) {
    const sa = r.sched.get(a), sb = r.sched.get(b), actualSec = tripTimeSec(r, a, b);
    if (!sa || !sb || actualSec == null) continue;
    const schedSec = sb.arr - sa.dep;
    if (schedSec > 0 && actualSec > 0 && Math.abs(actualSec - schedSec) <= 3600) out.push({ date: r.date, directionId: d, startHour: Math.floor(sa.dep / 3600), schedSec, actualSec });
  }
  return out;
}
type BranchRunTime = { fromStopId: string; toStopId: string; fromName: string; toName: string; stops: number; all: NonNullable<ReturnType<typeof runTimeStat>>; bands: Record<TimeBand | 'all', ReturnType<typeof runTimeStat>>; byHour: Array<{ hour: number } & NonNullable<ReturnType<typeof runTimeStat>>> };
const branchesByDir: Record<string, BranchRunTime[]> = {};
// Run time per regular pattern (CIV-945): each timed on its own trips only, over its own stops trimmed to reliably measured
// ends, the main one first. Patterns with the same stops (two shapes) are one line. `kind`: the main pattern, a short turn
// (its stops are a run of the main pattern's), or a branch.
type PatternRunTime = BranchRunTime & { kind: 'main' | 'shortTurn' | 'branch'; patternStops: number; fullPattern: boolean };
const patternsRunTimeByDir: Record<string, PatternRunTime[]> = {};
export const mainPatternRows: RunTimeRow[] = [];
type PatternGroup = { stops: string[]; ids: Set<string>; trips: number };
const patternGroupsByDir = new Map<number, { groups: PatternGroup[]; coverage: (stopId: string) => number }>();
for (const d of [...new Set(stretchRuns.map(r => r.directionId))].sort()) {
  const dirPatterns = [...patterns.values()].filter(p => p.directionId === d);
  const main = mainStretchStops(dirPatterns.map(p => ({ stops: p.stops.map(s => s.stopId), trips: tripsPerShape.get(p.id) ?? 0 })));
  // Coverage on good days only (CIV-318): a recording gap must not move the stretch that run time is measured over.
  const runs = stretchRuns.filter(r => r.directionId === d && inGoodDays.has(r.date));
  // The first stops of the route that are known to be measured poorly (the 510's tunnel) never end a stretch.
  const poorFirst = LIVE_DASHBOARD_UNCERTAIN_START[`${AGENCY}::${ROUTE}`]?.find(u => u.directionId === d)?.stops ?? 0;
  const coverage = (stopId: string) => {
    if (orderIndex(d, stopId) >= 0 && orderIndex(d, stopId) < poorFirst) return 0;
    const due = runs.filter(r => r.sched.has(stopId));
    return due.length ? due.filter(r => r.dep.has(stopId) || r.arr.has(stopId)).length / due.length : 0;
  };
  const stretch = reliableStretch(main, coverage);
  if (!stretch) continue;
  const a = stretch[0], b = stretch[stretch.length - 1];
  mainRunTimes.push(...runTimesBetween(d, a, b));
  // Branches: a regular pattern with its own long tail gets its own line, over the whole pattern (trimmed the same way).
  // Patterns are one per shape, so two shapes between the same two stops are one line: rows are every run between those
  // stops whatever its shape, so the shared line already counts all their trips, once.
  const branchLines: BranchRunTime[] = [];
  const seenSpans = new Set<string>();
  for (const p of branchPatterns(dirPatterns.map(p => ({ p, stops: p.stops.map(s => s.stopId), along: p.stops.map(s => s.along), trips: tripsPerShape.get(p.id) ?? 0 })), main, PIECE_PARAMS.minStops, PIECE_PARAMS.minKm * 1000)) {
    const span = reliableStretch(p.stops, coverage);
    if (!span || (span[0] === a && span[span.length - 1] === b)) continue;
    const key = `${span[0]}|${span[span.length - 1]}`;
    if (seenSpans.has(key)) continue;
    seenSpans.add(key);
    const rows = runTimesBetween(d, span[0], span[span.length - 1]).filter(r => inGoodDays.has(r.date));
    const stat = runTimeStat(rows);
    if (!stat) continue;
    branchLines.push({
      fromStopId: span[0], toStopId: span[span.length - 1], fromName: stopInfo(span[0]).name, toName: stopInfo(span[span.length - 1]).name, stops: span.length,
      all: stat,
      bands: Object.fromEntries(BANDS.map(band => [band, runTimeStat(rows.filter(r => band === 'all' || bandForHour(r.startHour) === band))])) as Record<TimeBand | 'all', ReturnType<typeof runTimeStat>>,
      byHour: [...new Set(rows.map(r => r.startHour % 24))].sort((x, y) => x - y).map(h => ({ hour: h, ...runTimeStat(rows.filter(r => r.startHour % 24 === h))! })),
    });
  }
  if (branchLines.length) branchesByDir[String(d)] = branchLines;
  {
    const groups = new Map<string, { stops: string[]; ids: Set<string>; trips: number }>();
    for (const p of regularPatterns(dirPatterns.map(q => ({ p: q, stops: q.stops.map(st => st.stopId), trips: tripsPerShape.get(q.id) ?? 0 })))) {
      const g = groups.get(p.stops.join('|')) ?? groups.set(p.stops.join('|'), { stops: p.stops, ids: new Set(), trips: 0 }).get(p.stops.join('|'))!;
      g.ids.add(p.p.id); g.trips += p.trips;
    }
    patternGroupsByDir.set(d, { groups: [...groups.values()].sort((x, y) => y.trips - x.trips), coverage });
  }
  const longest = dirPatterns.reduce<Pattern | null>((x, y) => (!x || y.stops.length > x.stops.length ? y : x), null);
  stretchInfo[String(d)] = {
    fromStopId: a, toStopId: b, fromName: stopInfo(a).name, toName: stopInfo(b).name, stops: stretch.length, routeStops: longest?.stops.length ?? stretch.length,
    fullRoute: !!longest && longest.stops[0]?.stopId === a && longest.stops[longest.stops.length - 1]?.stopId === b,
    mainPatternTrips: mainPatternRunTimes.filter(r => r.directionId === d && inGoodDays.has(r.date)).length,
    trips: mainRunTimes.filter(r => r.directionId === d && inGoodDays.has(r.date)).length,
  };
}
console.log(`runtime branches: ${Object.entries(branchesByDir).map(([d, bs]) => bs.map(x => `dir ${d} ${x.fromName} -> ${x.toName} (${x.stops} stops) n ${x.all.n}`).join('; ')).join('; ') || 'none'}`);
// The main pattern is picked once per route (the busiest of either direction), and in the other direction it is the
// pattern running the same way back: the one whose ends are nearest its ends swapped. So "Main" is one service both ways.
{
  const all = [...patternGroupsByDir].flatMap(([d, x]) => x.groups.map(g => ({ d, g })));
  const top = all.reduce<(typeof all)[number] | null>((a, b) => (!a || b.g.trips > a.g.trips ? b : a), null);
  const mainOf = new Map<number, PatternGroup>();
  if (top) {
    mainOf.set(top.d, top.g);
    const [f, l] = [stopInfo(top.g.stops[0]).lonLat, stopInfo(top.g.stops[top.g.stops.length - 1]).lonLat];
    for (const [d, x] of patternGroupsByDir) {
      if (d === top.d || !x.groups.length) continue;
      const gap = (g: PatternGroup) => { const a = stopInfo(g.stops[0]).lonLat, b = stopInfo(g.stops[g.stops.length - 1]).lonLat; return haversineM(a[1], a[0], l[1], l[0]) + haversineM(b[1], b[0], f[1], f[0]); };
      mainOf.set(d, x.groups.reduce((a, b) => (gap(b) < gap(a) ? b : a)));
    }
  }
  for (const [d, { groups, coverage }] of patternGroupsByDir) {
    const main = mainOf.get(d);
    if (!main) continue;
    const ordered = [main, ...groups.filter(g => g !== main)];
    const mainStops = main.stops;
    // A short turn: the main pattern's stops in a row, allowing for its own turning loop (up to 2 stops at either end off the main pattern).
    const isRunOfMain = (st: readonly string[]) => {
      let a = 0, b = st.length;
      while (a < 2 && a < b && !mainStops.includes(st[a])) a++;
      while (st.length - b < 2 && b > a && !mainStops.includes(st[b - 1])) b--;
      const core = st.slice(a, b), i = mainStops.indexOf(core[0]);
      return core.length >= 2 && i >= 0 && core.every((x, k) => mainStops[i + k] === x);
    };
    const lines: PatternRunTime[] = [];
    ordered.forEach((g, i) => {
      const span = reliableStretch(g.stops, coverage);
      if (!span) return;
      const rows = runTimesBetween(d, span[0], span[span.length - 1], g.ids).filter(r => inGoodDays.has(r.date));
      if (i === 0) mainPatternRows.push(...runTimesBetween(d, span[0], span[span.length - 1], g.ids));
      const stat = runTimeStat(rows);
      if (!stat) return;
      lines.push({
        kind: i === 0 ? 'main' : isRunOfMain(g.stops) ? 'shortTurn' : 'branch', patternStops: g.stops.length, fullPattern: span.length === g.stops.length,
        fromStopId: span[0], toStopId: span[span.length - 1], fromName: stopInfo(span[0]).name, toName: stopInfo(span[span.length - 1]).name, stops: span.length,
        all: stat,
        bands: Object.fromEntries(BANDS.map(band => [band, runTimeStat(rows.filter(r => band === 'all' || bandForHour(r.startHour) === band))])) as Record<TimeBand | 'all', ReturnType<typeof runTimeStat>>,
        byHour: [...new Set(rows.map(r => r.startHour % 24))].sort((x, y) => x - y).map(h => ({ hour: h, ...runTimeStat(rows.filter(r => r.startHour % 24 === h))! })),
      });
    });
    if (lines.length) patternsRunTimeByDir[String(d)] = lines;
  }
}
console.log(`runtime patterns: ${Object.entries(patternsRunTimeByDir).map(([d, ls]) => ls.map(x => `dir ${d} ${x.kind} ${x.fromName} -> ${x.toName} (${x.stops}/${x.patternStops} stops) n ${x.all.n} typ ${x.all.typicalMin}`).join('; ')).join('; ') || 'none'}`);
console.log(`runtime stretch: ${Object.entries(stretchInfo).map(([d, x]) => `dir ${d} ${x.fromName} -> ${x.toName} (${x.stops} stops) trips ${x.mainPatternTrips} -> ${x.trips}`).join('; ')}`);
export const windowRunTimes = mainRunTimes.filter(r => inWindow.has(r.date));
const goodRunTimes = keepGoodDays(mainRunTimes, inGoodDays);
const directionsSeen = [...new Set(goodRunTimes.map(r => r.directionId))].sort();
const rtFor = (rows: readonly RunTimeRow[]) => runTimeStat(rows);
export const runningTimeV3 = {
  stretch: stretchInfo,
  branches: branchesByDir,
  patterns: patternsRunTimeByDir,
  bands: Object.fromEntries(BANDS.map(band => [band, Object.fromEntries(directionsSeen.map(d => [String(d), rtFor(goodRunTimes.filter(r => r.directionId === d && (band === 'all' || bandForHour(r.startHour) === band)))]))])),
  byHour: Object.fromEntries(directionsSeen.map(d => [String(d), [...new Set(goodRunTimes.filter(r => r.directionId === d).map(r => r.startHour % 24))].sort((a, b) => a - b)
    .map(h => ({ hour: h, ...rtFor(goodRunTimes.filter(r => r.directionId === d && r.startHour % 24 === h))! }))])),
};
