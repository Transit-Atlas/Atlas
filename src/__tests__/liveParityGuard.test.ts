import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUNCHED_GAP_SEC, GAPPED_FACTOR, LIVE_STALE_SEC } from '../../shared/rules/live';
import { DEFAULT_CUTOFFS } from '../../shared/liveCutoffs';
import { NOW_WINDOW_MIN, routeNow } from '../../shared/liveNow';
import { RECENT_WINDOW_SEC, analysisNowDirections, analysisTripDirections, gapExtremes, lineModel, liveGaps, liveTripDirections, routeDirectionsNow, withStats, type RecentSnapshot } from '../../shared/liveCore';
import { routeGapsNow } from '../../shared/liveGapsNow';
import { median } from '../../shared/segmentStats';
import { vehicleStatus } from '../../shared/colors';
import { directionSummary } from '../apps/live/liveVehicles/directionSummary';
import type { SegmentDelayData } from '../../shared/liveSegmentData';

/**
 * CIV-3177 (Ryan: "Like my main concern is if things are calculated differently in both live modes"): main Live's
 * route card, Studio Live's route panel and the MCP's route_now must read a route right now the same way.
 *
 * CIV-3173 (Ryan: "should we have a 'core service' or something that feeds into everyting"): shared/liveCore.ts is the
 * Live core. The map's and Studio's card (LiveRoutePerformance) and the MCP's route_now (routeDirectionsNow) count each
 * direction's vehicles and the gaps between them there; route_now's stop-by-stop extras stay in shared/liveNow.ts. This guard:
 * - keeps Studio on the map's reading, never a copy of it;
 * - keeps the cut-offs both readings use equal to the one source (shared/rules/live.ts);
 * - lists every number the two readings type by hand. A new one fails here; a listed one that goes away fails too, so
 *   the list shrinks as CIV-3173 moves them into shared/rules/live.ts.
 * The lists are not the guard on their own: every file under src/apps/live and src/apps/studio is walked for
 * liveGaps callers and private gap, bunching or late thresholds, and the same buses are fed to the card's reading,
 * routeDirectionsNow, Studio's routeGapsNow and routeNow in the last describe below.
 */
const ROOT = join(import.meta.dirname, '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
/** CIV-5579: main Live's code is LiveVehicles.tsx and the hooks split out of it. */
const LIVE_MAP_FILES = ['src/apps/live/LiveVehicles.tsx', 'src/apps/live/liveVehicles/useLiveSelectionState.ts', 'src/apps/live/liveVehicles/useLiveFeedStatus.ts', 'src/apps/live/liveVehicles/useLiveResolvedVehicles.ts', 'src/apps/live/liveVehicles/useLiveMapActions.ts', 'src/apps/live/liveVehicles/useLiveRouteList.ts', 'src/apps/live/liveVehicles/useLiveSelectedRoute.ts', 'src/apps/live/liveVehicles/useLiveDirection.ts', 'src/apps/live/liveVehicles/useLiveDirectionModel.ts', 'src/apps/live/liveVehicles/useLiveCardSheet.ts', 'src/apps/live/liveVehicles/useLiveRowModel.ts', 'src/apps/live/liveVehicles/directionSummary.ts'];
const readLiveMap = () => LIVE_MAP_FILES.map(read).join('\n');

/** The files that work out a route's figures right now, for each of the three views. */
const RIGHT_NOW_FILES = [
  'shared/liveCore.ts',
  'shared/liveSnapshots.ts',
  'shared/liveNow.ts',
  'mcp/liveNowTools.ts',
  'local-api/live-recent.ts',
  'src/apps/live/components/LiveRoutePerformance.tsx',
  'src/apps/live/LiveVehicles.tsx',
  'src/apps/live/liveVehicles/constants.ts',
  'src/apps/studio/RouteRightNow.tsx',
] as const;

/** A number typed into a right-now file: a named constant, or a bare threshold of 100 or more in a comparison. */
const HAND_TYPED = [/^\s*(?:export )?const ([A-Z][A-Z0-9_]+) = [\d(][^;]*;/gm, /[<>]=?\s*(\d{3,})\b/g];

/**
 * Hand-typed numbers there today, by file. Each is a debt with an owner (CIV-3173), not a pattern to copy: the matching
 * figure in the other reading is named beside it where the two differ.
 */
const KNOWN: Record<string, string[]> = {
  // How close together one vehicle's two passings of a stop count once (a trip id changing at a terminal).
  'shared/liveNow.ts': ['SAME_VEHICLE_SEC'],
  // The gap strip's rows (a layout count) and how far apart two reports may be to place a passing between them.
  'shared/liveCore.ts': ['STRIP_ROWS'],
  'src/apps/live/liveVehicles/constants.ts': ['MIN_LIVE_ZOOM'],
  // How long the local server reuses a route's recorded half hour (a cache, not a figure).
  'local-api/live-recent.ts': ['CACHE_MS'],
};

function handTyped(text: string): string[] {
  return [...new Set(HAND_TYPED.flatMap(re => [...text.matchAll(re)].map(m => m[1])))];
}

/** Every app file under Live and Studio, found by walking rather than listed: a new hook is scanned because it exists. */
function walkApps(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (e.name !== '__tests__') out.push(...walkApps(`${dir}/${e.name}`));
    } else if (/\.(ts|tsx)$/.test(e.name) && !e.name.includes('.test.')) out.push(`${dir}/${e.name}`);
  }
  return out;
}
const LIVE_STUDIO_FILES = [...walkApps('src/apps/live'), ...walkApps('src/apps/studio')].sort();
const appCallers = (re: RegExp) => LIVE_STUDIO_FILES.filter(f => re.test(read(f)));

/**
 * Private gap, bunching or late thresholds typed in the apps today, by file. Each is not a right-now figure:
 * words people see, layout counts, or the weekly strip's own colour steps (route_now never reads those).
 */
const KNOWN_APP_THRESHOLDS: Record<string, string[]> = {
  // A grid class on the same line holds the CSS word gap; the count is tiles in a row.
  'src/apps/live/LiveDashboardView.tsx': ['>=5'],
  // Pixels between the strip's groups.
  'src/apps/live/components/BranchStrip.tsx': ['GROUP_GAP'],
  // How many rows the late stops map draws.
  'src/apps/live/components/lateStopsMapModel.ts': ['LATE_MAP_STOPS'],
  // A comment quoting the TTC's published words; the definition itself is shared.
  'src/apps/live/components/methodLines.tsx': ['>30', '>5'],
  // The weekly strip's delay and bunching colour steps.
  'src/apps/live/components/routeStripModel.ts': ['BUNCHING_STEP_LIMITS', 'DELAY_STEP_LIMITS', 'EARLY_STEP_MIN'],
};

/** A named number whose name speaks of gaps, bunching or lateness, or a bare comparison on such a line (0 and 1 are presence and counts, not thresholds). */
function appThresholds(): string[] {
  const fig = /(gap|bunch|gapped|late|early|delay|stale)/i;
  const found = new Set<string>();
  for (const f of LIVE_STUDIO_FILES) {
    const text = read(f);
    for (const m of text.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b[^=;]*?=\s*(-?\d|\[|\{)/g)) {
      if (!fig.test(m[1])) continue;
      if ((m[2] === '[' || m[2] === '{')) {
        const at = (m.index ?? 0) + m[0].length;
        const end = text.indexOf(';', at);
        if (!/\d/.test(text.slice(at, end === -1 ? text.length : end))) continue;
      }
      found.add(`${f}: ${m[1]}`);
    }
    for (const line of text.split('\n')) {
      if (!fig.test(line)) continue;
      for (const m of line.matchAll(/[<>]=?\s*(-?\d[\d_]*)\b/g)) {
        if (Math.abs(Number(m[1].replace(/_/g, ''))) >= 2) found.add(`${f}: ${m[0].replace(/\s+/g, '')}`);
      }
    }
  }
  return [...found];
}

describe('Live and Studio apps: no private right-now reading (CIV-3177)', () => {
  it('only the card works out live gaps in the apps, and no app file judges a gap or calls the MCP readers', () => {
    const card = 'src/apps/live/components/LiveRoutePerformance.tsx';
    expect(appCallers(/\bliveGaps\(/), 'liveGaps callers in the apps').toEqual([card]);
    expect(appCallers(/\bgapExtremes\(/), 'gapExtremes callers in the apps').toEqual([card]);
    expect(appCallers(/\b(?:routeDirectionsNow|stopVerdictsNow|routeNow|routeGapsNow)\(/), 'core and MCP readers called from the apps').toEqual([]);
    expect(appCallers(/\b(?:isLongGap|isBunchedGap|stopGapKind|stopBunching)\b|\bgapKind\(/), 'gap verdicts judged in the apps').toEqual([]);
    // CIV-6304: the route list's dot reads the slower direction through the one shared builder (routeListGaps), in no app file.
    expect(appCallers(/\bslowerDirectionGap\(/), 'slowerDirectionGap callers in the apps').toEqual([]);
    expect(appCallers(/\bbuildRouteListGaps\(/), 'routeListGaps callers in the apps').toEqual(['src/apps/live/LiveVehicles.tsx', 'src/apps/studio/Live.tsx']);
    // Late and on time come from the one shared rule (vehicleStatus), in the card's count and the row summary only.
    expect(appCallers(/\bvehicleStatus\(/), 'vehicleStatus callers in the apps').toEqual([card, 'src/apps/live/liveVehicles/directionSummary.ts']);
    expect(appCallers(/\bgetVehicleStatus\(/), 'getVehicleStatus callers in the apps').toEqual([]);
  });

  it('types no new gap, bunching or late threshold by hand in any app file', () => {
    const known = Object.entries(KNOWN_APP_THRESHOLDS).flatMap(([f, names]) => names.map(n => `${f}: ${n}`));
    const found = appThresholds().filter(x => !known.includes(x));
    expect(found, 'put the number in shared/rules/live.ts and import it').toEqual([]);
  });

  it('keeps no listed app threshold that is gone', () => {
    const now = appThresholds();
    const gone = Object.entries(KNOWN_APP_THRESHOLDS).flatMap(([f, names]) => names.filter(n => !now.includes(`${f}: ${n}`)).map(n => `${f}: ${n}`));
    expect(gone, 'remove it from KNOWN_APP_THRESHOLDS').toEqual([]);
  });
});

describe('Live right now: one way of reading a route (CIV-3177)', () => {
  it('Studio reads a route right now through the map card\'s own pieces, not a copy', () => {
    const studio = read('src/apps/studio/RouteRightNow.tsx');
    const map = readLiveMap();
    for (const piece of ['LiveRoutePerformance', 'resolveLiveVehicles', 'useLiveTripDirections', 'mergeIntoCardRows', 'groupVehiclesByDirection', 'directionSummary']) {
      expect(studio, `Studio's route panel should use ${piece}`).toContain(piece);
      expect(map, `main Live should use ${piece}`).toContain(piece);
    }
    // CIV-6304: each page polls the feed once, for its map and its card alike, and reads the timetable through one hook.
    for (const page of [read('src/apps/studio/useStudioLiveVehicles.ts'), map]) expect(page).toContain('useLiveFeeds');
    expect(studio).not.toContain('useLiveFeeds');
    for (const card of [studio, read('src/apps/live/liveVehicles/useLiveRouteCard.ts')]) {
      expect(card).toContain('useLiveRouteSchedule(');
      expect(card).not.toMatch(/liveScheduledRowsNow\(|liveNotRunningNow\(/);
    }
  });

  it('works out live gaps only in the core (and, until part 2, the card that calls it)', () => {
    expect(read('shared/liveCore.ts')).toMatch(/export function liveGaps\(/);
    expect(read('src/utils/livePerformance.ts')).toMatch(/^export \* from '\.\.\/\.\.\/shared\/liveCore';$/m);
    expect(read('src/utils/livePerformance.ts')).not.toMatch(/function /);
    const callers = RIGHT_NOW_FILES.filter(f => f !== 'shared/liveCore.ts' && /\bliveGaps\(/.test(read(f)));
    expect(callers).toEqual(['src/apps/live/components/LiveRoutePerformance.tsx']);
  });

  it("route_now reads each direction's vehicles and gaps from the core, from the same recordings as the card", () => {
    const tool = read('mcp/liveNowTools.ts');
    expect(tool).toMatch(/routeDirectionsNow\(/);
    expect(tool).toMatch(/recentFromSnapshots\(/);
    // The core gets each vehicle's direction as route_now placed it, never the feed's own field alone (TTC sends none,
    // so unlisted trips such as replacement buses were dropped and route_now counted fewer vehicles than the map).
    expect(tool).toMatch(/v\.d \?\? placedDir\.get\(v\.id\) \?\? inferLiveDirection\(/);
    // ...and places the rest with the map's own placement, which lives in the core (shared/liveDirection.ts) only.
    expect(read('src/utils/liveDirection.ts')).not.toMatch(/function /);
    expect(read('src/utils/liveResolveVehicles.ts')).toMatch(/inferLiveDirection/);
    expect(read('local-api/live-recent.ts')).toMatch(/recentFromSnapshots\(/);
  });

  it('both readings use the same cut-offs and window as shared/rules/live.ts', () => {
    expect(DEFAULT_CUTOFFS.bunchedWithinMin * 60).toBe(BUNCHED_GAP_SEC);
    expect(DEFAULT_CUTOFFS.gappedFactor).toBe(GAPPED_FACTOR);
    expect(RECENT_WINDOW_SEC).toBe(NOW_WINDOW_MIN * 60);
    // Both readings drop positions by the one stale age.
    expect(read('shared/liveNow.ts')).toMatch(/import \{[^}]*\bLIVE_STALE_SEC\b[^}]*\} from '\.\/rules\/live/);
    expect(read('shared/liveCore.ts')).toMatch(/import \{[^}]*\bLIVE_STALE_SEC\b[^}]*\} from '\.\/rules\/live/);
    expect(LIVE_STALE_SEC).toBeGreaterThan(0);
  });

  it('types no new live number by hand in the right-now files', () => {
    const found = RIGHT_NOW_FILES.flatMap(f => handTyped(read(f)).filter(n => !KNOWN[f]?.includes(n)).map(n => `${f}: ${n}`));
    expect(found, 'put the number in shared/rules/live.ts and import it').toEqual([]);
  });

  it('keeps no listed number that is gone', () => {
    const gone = Object.entries(KNOWN).flatMap(([f, names]) => {
      const now = handTyped(read(f));
      return names.filter(n => !now.includes(n)).map(n => `${f}: ${n}`);
    });
    expect(gone, 'remove it from KNOWN').toEqual([]);
  });
});

describe('Live coverage: one answer per agency (CIV-3173)', () => {
  it('reads vehicles and weekly figures from the core, never from its own list', async () => {
    const { liveAgencyCoverage } = await import('../../shared/liveCore');
    // YRT: vehicles on the map, no weekly figures; Kingston: weekly figures in Studio, never public vehicles (CIV-1716).
    expect(liveAgencyCoverage('yrt', ['ttc', 'kingston'])).toEqual({ hasVehicles: true, hasWeeklyFigures: false });
    expect(liveAgencyCoverage('kingston', ['ttc', 'kingston'])).toEqual({ hasVehicles: false, hasWeeklyFigures: true });
    expect(liveAgencyCoverage('ttc')).toEqual({ hasVehicles: true, hasWeeklyFigures: null });
  });
  it('the Worker and Studio\'s agency list take coverage from the core', () => {
    for (const f of ['workers/atlas-live-read/src/index.ts', 'local-api/live-studio-agencies.ts']) {
      const src = read(f);
      expect(src, f).toContain('liveAgencyCoverage(');
      expect(src, f).not.toContain('liveCloudServesVehicles');
    }
  });
});

describe('Live rows: gaps over the vehicles each row counts (#1958)', () => {
  it('the map and Studio hand the card their rows\' vehicles, and the card measures each row over them', () => {
    // TTC 504's analysis has one pattern per direction, so the pattern grouping put no vehicle on any row and rows with
    // 8 vehicles showed only the schedule. A row's gaps must come from the same vehicles as its count.
    for (const f of ['src/apps/live/LiveVehicles.tsx', 'src/apps/studio/RouteRightNow.tsx']) expect(read(f), f).toMatch(/rowVehicles=\{/);
    const card = read('src/apps/live/components/LiveRoutePerformance.tsx');
    expect(card).toMatch(/rowVehicles!?\.get\(/);
    expect(card).toContain('rowVehicles={rowVehicles}');
    // Each destination row is measured along its own shape (the card's rows carry it), not only the direction's line.
    expect(card).toMatch(/rowLineModel\(directionId, r\.coordinates\)/);
    expect(read('shared/liveScheduledHeadway.ts')).toMatch(/coordinates: shape\.length >= 2/);
  });
});

describe('Live map and Studio: one model (CIV-3173 part 2)', () => {
  it('reports row gaps under the route card\'s own direction, which the shared stretch is looked up by', () => {
    // TTC 504's analysis numbers westbound 0 and the card numbers eastbound 0, so each direction's shared-stretch figure
    // sat on the other direction's row, on the map and in Studio.
    const card = read('src/apps/live/components/LiveRoutePerformance.tsx');
    expect(card).toContain('onDestinationGaps(cardDirId ?? directionId, gaps)');
    expect(read('shared/liveScheduledHeadway.ts')).toMatch(/cardDirId: group\.dirId/g);
  });
  it('the map pairs trip directions from vehicles placed by shape alone, as Studio does', () => {
    // Fed its own resolved vehicles, a wrong pairing held itself in place on the map only.
    expect(readLiveMap()).toMatch(/useLiveTripDirections\(pairingSlug, selectedGroup\?\.routeShortName \?\? null, guessedSelected\)/);
    expect(read('src/apps/studio/RouteRightNow.tsx')).toMatch(/useLiveTripDirections\(slug, routeShortName, guessed, true\)/);
  });
});

describe('Live, Studio and route_now on the same buses (CIV-3177)', () => {
  // One direction east along six stops 400 m apart, every 5 min at each stop (as shared/liveStopVerdict.test.ts).
  const lat = 43.65;
  const M_LON = 111_320 * Math.cos((lat * Math.PI) / 180);
  const at = (east: number): [number, number] => [-79.4 + east / M_LON, lat];
  const ids = Array.from({ length: 6 }, (_, i) => `s${i}`);
  const band = { trips: 100, gaps: 50, days: 5, scheduledMedianGapSec: 300, actualMedianGapSec: 300, withinShare: 1, excessWaitSec: 0 };
  const data = {
    agency: 'x', route: '1', generatedAt: '', dates: [], observations: 0, directionLabels: { 0: 'East' },
    segments: ids.slice(1).map((to, i) => ({ fromStopId: ids[i], toStopId: to, fromName: `Stop ${i}`, toName: `Stop ${i + 1}`, directionId: 0, bands: { all: { ...band, actualMedianSec: 60 } }, coordinates: [at(i * 400), at((i + 1) * 400)] })),
    headways: ids.map((stopId, i) => ({ stopId, stopName: `Stop ${i}`, directionId: 0, bands: { all: band }, coordinates: [at(i * 400)] })),
    tripDirections: { 0: ['A-trip', 'B-trip', 'C-trip'] },
  } as unknown as SegmentDelayData & { tripDirections: Record<string, string[]>; directionLabels: Record<string, string> };

  const NOW = 1_800_000_000;
  const SPEED = 400 / 60; // one stop a minute
  /** A reading a minute for the half hour; each car leaves the first stop at its own time and stands at the last. */
  function recent(runs: Array<[id: string, startSec: number]>): RecentSnapshot[] {
    const out: RecentSnapshot[] = [];
    for (let t = NOW - NOW_WINDOW_MIN * 60; t <= NOW; t += 60) {
      out.push({ capturedAt: t, v: runs.filter(([, s]) => t >= s).map(([id, s]) => { const [lon, la] = at(Math.min((t - s) * SPEED, 2000)); return [id, `${id}-trip`, la, lon, t] as [string, string, number, number, number]; }) });
    }
    return out;
  }
  const dirOf = analysisTripDirections(data.tripDirections);
  /** The same buses as route_now and Studio's network gaps read them, each placed by the analysis where it knows the trip. */
  const nowSnapshots = (rec: RecentSnapshot[]) => rec.map(s => ({ capturedAt: s.capturedAt, vehicles: s.v.map(([id, tripId, la, lon, t]) => ({ id, r: 'route', tripId, d: dirOf.get(tripId) ?? null, lat: la, lon, t })) }));
  const vehiclesOf = (runs: Array<[string, number]>) => runs.map(([id]) => ({ tripId: `${id}-trip`, directionId: 0 }));
  // Bunched pair, one car long ago, three cars five apart, and a bunched pair with an unlisted bus (D, as replacement buses run).
  const SCENARIOS: Array<Array<[string, number]>> = [
    [['A', NOW - 300], ['B', NOW - 240]],
    [['A', NOW - 1500]],
    [['A', NOW - 600], ['B', NOW - 300], ['C', NOW - 60]],
    [['A', NOW - 300], ['B', NOW - 240], ['D', NOW - 180]],
  ];

  it('is the card call below, and Studio renders that same card', () => {
    // The card reading replicated here is bound to the card's own whole-line call, so the two cannot drift apart alone.
    expect(read('src/apps/live/components/LiveRoutePerformance.tsx')).toContain('{ skipUnseenAdded: true, countFewCars: true, wholeLine: true, extraTrips }');
    const studio = read('src/apps/studio/RouteRightNow.tsx');
    expect(studio).toContain('<LiveRoutePerformance');
    expect(studio).toMatch(/rowVehicles=\{groups\}/);
  });

  it('the card, the core behind route_now and Studio network gaps give one answer for each set of buses', () => {
    const line = lineModel(data, 0)!;
    for (const runs of SCENARIOS) {
      const rec = recent(runs);
      // The card's whole-line reading (DirectionRightNow's wholeOf), over the same recordings.
      const card = liveGaps(data, line, withStats(line, 'all'), 'all', rec, NOW, { skipUnseenAdded: true, countFewCars: true, wholeLine: true, extraTrips: liveTripDirections(vehiclesOf(runs), data.tripDirections).get(0) })!;
      const ext = gapExtremes(card);
      // The core route_now pairs with its stop verdicts (routeDirectionsNow), and Studio Live's network figure (routeGapsNow).
      const core = routeDirectionsNow(data, rec, NOW, null, vehiclesOf(runs))[0];
      expect(core.vehicles, `vehicles for ${runs.map(r => r[0]).join(',')}`).toBe(card.cars);
      expect(core.vehicleIds).toEqual(card.carIds ?? []);
      expect(core.gaps).toEqual(ext);
      expect(core.medianMin ?? null).toBe(ext ? median(card.gapsMin.filter((g): g is number => g != null)) : null);
      expect(routeGapsNow(data, nowSnapshots(rec), new Set(['route']), NOW, null)).toEqual([
        { directionId: 0, gap: ext ? { from: ext.rangeFrom, longest: ext.longest.min, median: core.medianMin } : null },
      ]);
    }
  });

  it('route_now calls the same buses bunched and too far apart as the core verdict in its own answer', () => {
    for (const runs of SCENARIOS) {
      const rec = recent(runs);
      const core = routeDirectionsNow(data, rec, NOW, null, vehiclesOf(runs))[0];
      const mcp = routeNow({ snapshots: nowSnapshots(rec), routeIds: ['route'], directions: analysisNowDirections(data, 'all'), nowSec: NOW }).directions[0];
      expect(core.verdict?.longest?.tooFar ?? false, `too far apart for ${runs.map(r => r[0]).join(',')}`).toBe(mcp.gappedNow.length > 0);
      expect(core.verdict?.shortest?.tooClose ?? false, `bunched for ${runs.map(r => r[0]).join(',')}`).toBe(mcp.bunchedNow.length > 0);
    }
  });

  it('the card on-time count and a row late count read one shared vehicle rule', () => {
    const vs = [-2, 0, 5.5, 5.6, 12].map(delayMin => ({ delayMin }));
    // The card counts the shared rule's on-time cars among those reporting a delay; the row summary counts its late cars.
    expect(vs.filter(v => vehicleStatus(v) === 'on_time').length).toBe(2);
    expect(directionSummary(vs as unknown as Parameters<typeof directionSummary>[0], 'buses')).toContain('2 late');
  });
});
