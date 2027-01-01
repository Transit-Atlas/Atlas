import { describe, expect, it } from 'vitest';
import { directionOtherPatternStops, directionStopsInOrder, gapKind, loneTripTowards, nowDirections, routeNow, NOW_WINDOW_MIN, type NowDirection, type NowRouteRow, type NowSnapshot } from './liveNow';
import { DEFAULT_CUTOFFS } from './liveCutoffs';
import { towardHeadsignLabel } from './cleanHeadsign';
import { directionBranchFallback } from './headsignDisplay';
import { LIVE_STALE_SEC } from './rules/live';

// A trunk running east (stops t0–t5, 400 m apart), then two branches: north (n1–n3) and south (s1–s3).
const lat = 43.65;
const M_LAT = 111_320, M_LON = 111_320 * Math.cos((lat * Math.PI) / 180);
const at = (east: number, north = 0) => ({ lat: lat + north / M_LAT, lon: -79.4 + east / M_LON });
const trunk = Array.from({ length: 6 }, (_, i) => ({ stopId: `t${i}`, name: `Trunk ${i}`, ...at(i * 400), scheduledGapMin: 5 }));
const north = [1, 2, 3].map(i => ({ stopId: `n${i}`, name: `North ${i}`, ...at(2000, i * 400), scheduledGapMin: 10 }));
const south = [1, 2, 3].map(i => ({ stopId: `s${i}`, name: `South ${i}`, ...at(2000, -i * 400), scheduledGapMin: 10 }));
const dir0: NowDirection = { directionId: 0, label: 'East', patterns: [[...trunk, ...north], [...trunk, ...south]] };
const NOW = 1_800_000_000;
const SPEED = 400 / 60; // one stop a minute

/** Where a vehicle on a branch is `m` metres from the start. */
function pos(m: number, branch: 'n' | 's') {
  if (m <= 2000) return at(m);
  return at(2000, (branch === 'n' ? 1 : -1) * Math.min(m - 2000, 1200));
}
/** A reading every minute for the half hour; each vehicle starts at t0 at its own time on its branch, then stands at the end. */
function snaps(runs: Array<[id: string, startSec: number, branch: 'n' | 's']>, until = NOW): NowSnapshot[] {
  const out: NowSnapshot[] = [];
  for (let t = NOW - NOW_WINDOW_MIN * 60; t <= until; t += 60) {
    out.push({ capturedAt: t, vehicles: runs.filter(([, s]) => t >= s).map(([id, s, b]) => ({ id, r: '504', tripId: `${id}-trip`, d: 0, ...pos(Math.min((t - s) * SPEED, 3200), b), t })) });
  }
  return out;
}
const run = (r: Array<[string, number, 'n' | 's']>, extra: Partial<Parameters<typeof routeNow>[0]> = {}) => routeNow({ snapshots: snaps(r), routeIds: ['504'], directions: [dir0], nowSec: NOW, ...extra });

describe('a route right now (CIV-1870)', () => {
  it('finds where the last two vehicles passed close together, on the trunk both branches share', () => {
    // N on the north branch and S on the south one, 1 minute apart, through the trunk in the last few minutes.
    const d = run([['N', NOW - 300, 'n'], ['S', NOW - 240, 's']]).directions[0];
    expect(d.bunchedNow).toHaveLength(1);
    expect(d.bunchedNow[0]).toMatchObject({ fromStop: 'Trunk 1', minutes: 1 });
    expect(d.vehiclesNow).toBe(2);
  });

  it('calls a wait gapped against each stop’s own scheduled gap, and keeps stops no vehicle passed apart', () => {
    // One vehicle went through about 25 minutes ago and stands at the end of the north branch; nothing since.
    const d = run([['A', NOW - 1760, 'n']]).directions[0];
    expect(d.standingNow).toBe(1);
    // Trunk (every 5) and north (every 10): 20+ minutes is gapped (the terminal stop is left out).
    expect(d.gappedNow.map(g => [g.fromStop, g.toStop])).toEqual([['Trunk 1', 'North 3']]);
    // The south branch saw nothing in the half hour: not called gapped.
    expect(d.noneSeen.map(g => [g.fromStop, g.toStop])).toEqual([['South 1', 'South 3']]);
    expect(d.longestWait!.minutes).toBeGreaterThan(20);
  });

  it('a wait already gapped counts in the half hour\'s gappedShare (CIV-5277, Atlas-Internal#1636)', () => {
    // Two vehicles about 25 minutes ago, nothing since: the waits are gapped now, and the half hour says so (it read 0).
    const d = run([['A', NOW - 1760, 'n'], ['B', NOW - 1500, 'n']]).directions[0];
    expect(d.gappedNow.length).toBeGreaterThan(0);
    expect(d.lastHalfHour!.gappedShare).toBeGreaterThan(0);
    // Every stop listed in gappedNow is a gapped gap in the count.
    const listed = d.gappedNow.reduce((k, g) => k + g.stops, 0);
    expect(Math.round(d.lastHalfHour!.gappedShare * d.lastHalfHour!.gaps)).toBeGreaterThanOrEqual(listed);
  });

  it('a wait not yet gapped adds nothing to the half hour', () => {
    const d = run([['A', NOW - 1760, 'n']], { cutoffs: { ...DEFAULT_CUTOFFS, gappedFactor: 6 } }).directions[0];
    expect(d.gappedNow).toHaveLength(0);
    expect(d.lastHalfHour?.gappedShare ?? 0).toBe(0);
  });

  it('a recorded route with no vehicle in the half hour still reports every stop as none seen (CIV-1928)', () => {
    const d = run([]).directions[0];
    expect(d.vehiclesNow).toBe(0);
    expect(d.noneSeen.length).toBeGreaterThan(0);
    expect(d.noneSeen[0]).toMatchObject({ fromStop: 'Trunk 1' });
  });

  it('follows a planner’s own cutoffs', () => {
    expect(run([['A', NOW - 1760, 'n']], { cutoffs: { ...DEFAULT_CUTOFFS, gappedFactor: 6 } }).directions[0].gappedNow).toHaveLength(0);
    expect(run([['N', NOW - 300, 'n'], ['S', NOW - 180, 's']]).directions[0].bunchedNow).toHaveLength(0);
    expect(run([['N', NOW - 300, 'n'], ['S', NOW - 180, 's']], { cutoffs: { ...DEFAULT_CUTOFFS, bunchedWithinMin: 3 } }).directions[0].bunchedNow).toHaveLength(1);
    expect(gapKind(200, 10, { ...DEFAULT_CUTOFFS, bunchedWithinMin: 4 })).toBe('bunched');
  });

  it('has no current figures when the newest reading is too old', () => {
    const r = routeNow({ snapshots: snaps([['A', NOW - 600, 'n']], NOW - LIVE_STALE_SEC - 60), routeIds: ['504'], directions: [dir0], nowSec: NOW });
    expect(r).toMatchObject({ stale: true, directions: [] });
  });

  it('a vehicle that stopped reporting is not on the route now, though the newest reading still holds it; the stops it passed still count (CIV-8167)', () => {
    const quietFor = (sec: number | null) => {
      const s = snaps([['A', NOW - 900, 'n'], ['B', NOW - 600, 'n']]).map(x => ({ ...x, vehicles: x.vehicles.map(v => (v.id !== 'B' ? v : sec == null || sec <= 0 ? { ...v, t: sec } : { ...v, t: Math.min(v.t!, NOW - sec) })) }));
      return routeNow({ snapshots: s, routeIds: ['504'], directions: [dir0], nowSec: NOW }).directions[0];
    };
    const old = quietFor(LIVE_STALE_SEC + 1);
    expect(old.vehicleIdsNow).toEqual(['A']);
    expect(old.vehiclesNow + old.standingNow).toBe(1);
    expect(old.lastPassedNow.map(x => x.vehicleId)).toEqual(['A']);
    expect(old.lastHalfHour!.gaps).toBeGreaterThan(0);
    // At the limit it still counts, and so does one that gives no time of its own.
    expect([...quietFor(LIVE_STALE_SEC).vehicleIdsNow].sort()).toEqual(['A', 'B']);
    for (const none of [null, 0, -1]) {
      expect([...quietFor(none).vehicleIdsNow].sort()).toEqual(['A', 'B']);
      // Its positions count from the readings they came in, so the stops it passed do too.
      expect(quietFor(none).lastPassedNow.map(x => x.vehicleId).sort()).toEqual(['A', 'B']);
    }
  });

  it('places a vehicle by the stops it passed when the feed gives no direction, and ignores other routes', () => {
    const s = snaps([['A', NOW - 600, 'n'], ['B', NOW - 300, 'n']]).map(x => ({ ...x, vehicles: [...x.vehicles.map(v => ({ ...v, d: null })), { id: 'Z', r: '505', d: 0, ...at(100), t: x.capturedAt }] }));
    const d = routeNow({ snapshots: s, routeIds: ['504'], directions: [dir0], nowSec: NOW }).directions[0];
    expect(d.vehiclesNow).toBe(2);
    expect(d.lastHalfHour!.gaps).toBeGreaterThan(3);
  });

  it('builds each direction’s patterns from the route’s rows, with each stop’s scheduled gap for the period', () => {
    const stops = new Map([...trunk, ...north].map(s => [s.stopId, s]));
    const rows: NowRouteRow[] = [
      { directionId: 0, headsign: 'North', stopOrder: [...trunk, ...north].map(s => s.stopId), stopPeriodHeadways: { t0: { pmPeak: 5 }, n1: { pmPeak: 10 } } },
      { directionId: 0, headsign: 'Short', stopOrder: ['t0', 't1'], stopPeriodHeadways: {} },
    ];
    const [d] = nowDirections(rows, stops, 'pmPeak');
    expect(d.label).toBe('To North');
    expect(d.patterns).toHaveLength(2);
    expect(d.patterns[0].find(s => s.stopId === 'n1')!.scheduledGapMin).toBe(10);
    expect(d.patterns[0].find(s => s.stopId === 't2')!.scheduledGapMin).toBeNull();
  });
});

describe('where each vehicle is now (CIV-3242)', () => {
  it('gives each vehicle its last stop passed, front of the line first', () => {
    // N set off 5 minutes ago (near Trunk 5), S 2 minutes ago (near Trunk 2).
    const d = run([['S', NOW - 120, 's'], ['N', NOW - 300, 'n']]).directions[0];
    expect(d.lastPassedNow.map(x => x.vehicleId)).toEqual(['N', 'S']);
    const [n, s] = d.lastPassedNow;
    expect(n.stop).toMatch(/^Trunk [45]$/);
    expect(s.stop).toMatch(/^Trunk [12]$/);
    expect(NOW - s.passedAt!).toBeLessThanOrEqual(120);
    expect(n.moving && s.moving).toBe(true);
  });

  it('a vehicle seen passing a stop in the last 10 minutes is never called standing (CIV-4233)', () => {
    // C ran from t0 to 300 m, then crept: 380 m for most of the window and 420 m (past Trunk 1) in the last 2 minutes,
    // under 200 m of movement in 10 minutes but a stop passed a minute or two ago.
    const s: NowSnapshot[] = [];
    for (let t = NOW - NOW_WINDOW_MIN * 60, i = 0; t <= NOW; t += 60, i++) {
      const m = i < 3 ? i * 100 : t < NOW - 120 ? 380 : 420;
      s.push({ capturedAt: t, vehicles: [{ id: 'C', r: '504', tripId: 'C-trip', d: 0, ...at(m), t }] });
    }
    const d = routeNow({ snapshots: s, routeIds: ['504'], directions: [dir0], nowSec: NOW }).directions[0];
    const [c] = d.lastPassedNow;
    expect(c.stop).toBe('Trunk 1');
    expect(NOW - c.passedAt!).toBeLessThanOrEqual(180);
    expect(c.moving).toBe(true);
    expect(d.standingNow).toBe(0);
  });
});

describe('each stretch lists its own stops (#1970, CIV-3263)', () => {
  it('names every stop in a stretch in order, including a branch the longest pattern lacks', () => {
    const d = run([['A', NOW - 1760, 'n']]).directions[0];
    expect(d.gappedNow[0].stopNames).toEqual(['Trunk 1', 'Trunk 2', 'Trunk 3', 'Trunk 4', 'Trunk 5', 'North 1', 'North 2', 'North 3']);
    expect(d.gappedNow[0].stops).toBe(d.gappedNow[0].stopNames.length);
    // The south branch isn't on the first (north) pattern, which route_now's stopsInOrder lists.
    expect(d.noneSeen[0].stopNames).toEqual(['South 1', 'South 2', 'South 3']);
  });
});

describe('a vehicle\'s last stop passed comes before the next stop the Live map gives it (CIV-4314, CIV-4350)', () => {
  // The readings from 2026-12-06 6:25-6:32 PM: 504 car 4501 eastbound listed "At Roncesvalles at Marion St South Side"
  // with "Queen St West at Roncesvalles East Side" as its last stop passed, and 506 cars 4601 and 4524 with one stop
  // (Gerrard at Alton Ave, Gerrard at Sumach St) as both their last stop passed and their next stop.
  const names = ['Roncesvalles at Howard Park', 'Roncesvalles at Galley', 'Roncesvalles at Marion St South Side', 'Queen St West at Roncesvalles East Side', 'Queen St West at Triller', 'Queen St West at Jameson'];
  const line: NowDirection = { directionId: 0, label: 'East', patterns: [trunk.map((st, i) => ({ ...st, name: names[i] }))] };
  // 200 s after setting off at one stop a minute, the GPS has the car past the fourth stop (1,200 m), as on the corner.
  const reading = (nextStop?: string | null) => routeNow({ snapshots: snaps([['4501', NOW - 200, 'n']]), routeIds: ['504'], directions: [line], nowSec: NOW, ...(nextStop !== undefined ? { nextStopOf: () => nextStop } : {}) }).directions[0].lastPassedNow[0];

  it('never puts a car behind its own last stop passed (504 car 4501 at Marion)', () => {
    expect(reading().stop).toBe('Queen St West at Roncesvalles East Side'); // the GPS alone
    expect(reading('Roncesvalles at Marion St South Side').stop).toBe('Roncesvalles at Galley');
  });

  it('never names one stop as both the last passed and the next (506 cars 4601, 4524)', () => {
    const x = reading('Queen St West at Roncesvalles East Side');
    expect(x.stop).toBe('Roncesvalles at Marion St South Side');
    expect(x.passedAt).not.toBeNull();
  });

  it('keeps the latest stop passed when the map\'s next stop is ahead of it, not on the line, or not given', () => {
    expect(reading('Queen St West at Triller').stop).toBe('Queen St West at Roncesvalles East Side');
    expect(reading('Dundas West Station').stop).toBe('Queen St West at Roncesvalles East Side');
    expect(reading(null).stop).toBe('Queen St West at Roncesvalles East Side');
  });

  it('says no stop passed rather than one past the next stop, when it passed none before it', () => {
    const x = reading('Roncesvalles at Howard Park');
    expect(x.stop).toBeNull();
    expect(x.passedAt).toBeNull();
  });
});

describe('a stop only lone trips serve (CIV-4547)', () => {
  const rows = [
    { directionId: 0, headsign: 'Downtown', stopOrder: ['a', 'b', 'c'], stopPeriodHeadways: { a: { midday: 15 } } },
    { directionId: 1, headsign: 'Airport', stopOrder: ['c', 'b', 'a'], stopLoneDepartures: { x: [7 * 60 + 5] } },
  ];
  it('names the lone trip’s direction there, as the stop card lists it', () => {
    expect(loneTripTowards(rows, 'x')).toEqual({ towards: directionBranchFallback(1, towardHeadsignLabel('Airport')), directionId: 1 });
    expect(loneTripTowards(rows, 'x', new Map([[1, 'To the airport']]))?.towards).toBe('To the airport');
  });
  it('names nothing at a stop no lone trip serves', () => {
    expect(loneTripTowards(rows, 'a')).toBeNull();
    expect(loneTripTowards([{ directionId: 0, stopLoneDepartures: { x: [] } }], 'x')).toBeNull();
  });
});

describe('stops vehicles went past without being seen (#1573)', () => {
  // Hamilton's B-Line read a 24-minute wait and "none seen" at stops vehicles had since passed beyond. Here A runs the
  // trunk but leaves the line (300 m north) between 600 and 1400 m, so Trunk 2 and Trunk 3 are never seen passed.
  function diverted(startSec: number): NowSnapshot[] {
    const out: NowSnapshot[] = [];
    for (let t = NOW - NOW_WINDOW_MIN * 60; t <= NOW; t += 60) {
      if (t < startSec) { out.push({ capturedAt: t, vehicles: [] }); continue; }
      const m = Math.min((t - startSec) * SPEED, 3200);
      const p = m > 600 && m < 1400 ? at(m, 300) : pos(m, 'n');
      out.push({ capturedAt: t, vehicles: [{ id: 'A', r: '504', tripId: 'A-trip', d: 0, ...p, t }] });
    }
    return out;
  }
  it('lists them apart, and keeps them out of none seen, gapped and the longest wait', () => {
    const d = routeNow({ snapshots: diverted(NOW - 900), routeIds: ['504'], directions: [dir0], nowSec: NOW }).directions[0];
    expect(d.wentPastNow.map(g => [g.fromStop, g.toStop])).toEqual([['Trunk 2', 'Trunk 3']]);
    expect(d.noneSeen.flatMap(g => g.stopNames)).not.toContain('Trunk 2');
    expect(d.gappedNow.flatMap(g => g.stopNames)).not.toContain('Trunk 3');
    expect(['Trunk 2', 'Trunk 3']).not.toContain(d.longestWait?.stop);
  });
  it('lists nothing when every vehicle was seen at every stop it went past', () => {
    expect(run([['A', NOW - 900, 'n']]).directions[0].wentPastNow).toEqual([]);
  });
});

describe('the stop list follows the pattern most trips run, and names the other patterns\' own stops (#1562)', () => {
  // The TTC 504: its longest pattern ran Queen St W (here the north branch, few trips) while most cars ran King St W (south).
  const stops = new Map([...trunk, ...north, ...south].map(s => [s.stopId, s]));
  const rows: NowRouteRow[] = [
    { directionId: 0, headsign: 'Queen', stopOrder: [...trunk, ...north].map(s => s.stopId), departuresInDay: 20 },
    { directionId: 0, headsign: 'King', stopOrder: [...trunk, ...south.slice(0, 2)].map(s => s.stopId), departuresInDay: 180 },
  ];
  // CIV-5388: the direction takes the busiest pattern's name too, so its name and its stops are the same branch.
  it('leads with the busiest pattern, and names the direction after it', () => {
    const [d] = nowDirections(rows, stops, null);
    expect(directionStopsInOrder(d).stopsInOrder.at(-1)).toBe('South 2');
    expect(d.label).toBe('To King');
  });
  it('lists where each other pattern leaves the list, its own stops, and where it rejoins', () => {
    const [d] = nowDirections(rows, stops, null);
    expect(directionOtherPatternStops(d)).toEqual([{ after: 'Trunk 5', stopNames: ['North 1', 'North 2', 'North 3'], then: null }]);
    const detour = { ...d, patterns: [d.patterns[0], [trunk[0], trunk[1], { ...north[0], stopId: 'q1', name: 'Queen 1' }, trunk[4], trunk[5]]] };
    expect(directionOtherPatternStops(detour)).toEqual([{ after: 'Trunk 1', stopNames: ['Queen 1'], then: 'Trunk 4' }]);
  });
  it('keeps the longest first when the rows have no trip counts', () => {
    const [d] = nowDirections(rows.map(({ departuresInDay: _n, ...r }) => r), stops, null);
    expect(directionStopsInOrder(d).stopsInOrder.at(-1)).toBe('North 3');
  });
});

// CIV-5388 (Transit-Atlas/Atlas-Internal#1610): TTC 29's main pattern ends at Dufferin Gate, but the direction was named
// after the longer Princes' Gates pattern, so 45 stops sat under the wrong branch's name.
describe('a direction is named after the pattern its stops list (CIV-5388)', () => {
  it('takes the main pattern\'s headsign, not the longest pattern\'s', () => {
    const stops = new Map(['a', 'b', 'c', 'dg', 'pg', 'pg2'].map(id => [id, { name: id, lat: 0, lon: 0 }] as const));
    const rows: NowRouteRow[] = [
      { directionId: 0, headsign: "Exhibition (Princes' Gates)", stopOrder: ['a', 'b', 'c', 'pg', 'pg2'], departuresInDay: 20 },
      { directionId: 0, headsign: 'Exhibition (Dufferin Gate)', stopOrder: ['a', 'b', 'c', 'dg'], departuresInDay: 90 },
    ];
    const [d] = nowDirections(rows, stops, null);
    expect(d.patterns[0].map(s => s.stopId)).toEqual(['a', 'b', 'c', 'dg']);
    expect(d.label).toBe(directionBranchFallback(0, towardHeadsignLabel('Exhibition (Dufferin Gate)')));
  });
});
