// CIV-6050: the release gate asks the new file whether the ordinary service is still in it. Invented figures in the shapes of
// real cases: MiWay 126 and STM 444 must pass; COAST 43 on Sundays (14 to 1) and Waco TL-58 must be held.
import { describe, expect, it } from 'vitest';
import { evaluateAgency, type ArtifactSummary } from '../releaseDiff.js';
import type { DayTrips, LineService } from '../ordinaryService.js';

const TODAY = '20261221';
type Lines = Record<string, DayTrips>;
const runs = (t: DayTrips) => t.some(n => n > 0);
/** An output drawing the lines with trips, departures as given. */
const summary = (lines: Lines, extra: Partial<ArtifactSummary> = {}): ArtifactSummary => {
  const drawn = Object.entries(lines).filter(([, t]) => runs(t));
  const day = (i: 0 | 1 | 2) => drawn.filter(([, t]) => t[i] > 0);
  const sum = (i: 0 | 1 | 2) => drawn.reduce((n, [, t]) => n + t[i], 0);
  return {
    counts: { stops: 1000, stopPoints: 1000, routes: drawn.length, lines: drawn.length, departures: { Weekday: sum(0), Saturday: sum(1), Sunday: sum(2) } },
    modes: ['Bus'], contentHash: JSON.stringify(lines), routeSignatures: drawn.map(([l]) => `${l}|0,0|1,1`),
    lineRouteIds: Object.fromEntries(drawn.map(([l]) => [l, [`r${l}`]])), lineTrips: Object.fromEntries(drawn),
    weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
    filterHeadways: Object.fromEntries(day(0).map(([l, t]) => [`Weekday|all|${l}`, 1200 / t[0]])),
    dayFeatures: { Weekday: day(0).length, Saturday: day(1).length, Sunday: day(2).length },
    ...extra,
  } as ArtifactSummary;
};
const service = (now: Lines, ordinary: Lines): Record<string, LineService> => Object.fromEntries(Object.keys({ ...now, ...ordinary }).map(l => {
  const n = now[l] ?? [0, 0, 0];
  return [l, { now: n, ordinary: ordinary[l] ?? [0, 0, 0], ...(!runs(n) && ordinary[l] ? { back: '20270104' } : {}) }];
}));
const gate = (live: ArtifactSummary, next: ArtifactSummary) => evaluateAgency({ slug: 'x', live, next, allowMissingLive: false }, [], TODAY);
const reds = (live: ArtifactSummary, next: ArtifactSummary) => gate(live, next).filter(f => f.level === 'red').map(f => f.flag);

const net = (n: number, trips: DayTrips = [60, 40, 30]): Lines => Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i + 1), trips]));
const without = (lines: Lines, ...gone: string[]): Lines => Object.fromEntries(Object.entries(lines).filter(([l]) => !gone.includes(l)));
const usual = { ...net(10), '126': [40, 0, 0] as DayTrips };

describe('a line out for the week', () => {
  it('passes, named with its return date, when the file runs it again about as live had it', () => {
    const now = without(usual, '126');
    const flags = gate(summary(usual), summary(now, { ordinaryService: service(now, usual) }));
    expect(flags.filter(f => f.level === 'red')).toEqual([]);
    expect(flags.find(f => f.flag === 'line-lost')?.message).toContain('126 not running this week; back on 20270104');
  });
  it('is held when it comes back with far less, or not on a day live has it', () => {
    const now = without(usual, '126');
    expect(reds(summary(usual), summary(now, { ordinaryService: service(now, { ...usual, '126': [12, 0, 0] }) }))).toEqual(['line-lost']);
    const wasSaturday = { ...usual, '126': [40, 20, 0] as DayTrips };
    expect(reds(summary(wasSaturday), summary(now, { ordinaryService: service(now, usual) }))).toEqual(['line-lost']);
  });
  it('is held when the new file never runs it, or ends before an ordinary week', () => {
    const now = without(usual, '126');
    expect(reds(summary(usual), summary(now, { ordinaryService: service(now, now) }))).toEqual(['line-lost']);
    expect(reds(summary(usual), summary(now, { ordinaryService: service(now, {}), resumingRoutes: { r126: '20270102' } }))).toEqual(['line-lost']);
  });
  it('passes in the very file live was built from, but a line that file runs this week is our fault and is held', () => {
    const now = without(usual, '126');
    const same = { builtFeed: 'abc' };
    expect(reds(summary(usual, same), summary(now, { ...same, ordinaryService: service(now, now) }))).toEqual([]);
    expect(reds(summary(usual, same), summary(now, { ...same, ordinaryService: service(usual, usual) }))).toEqual(['line-lost']);
  });
  it('matches by line when the new file renumbers its route ids', () => {
    const now = without(usual, '126');
    const next = summary(now, { ordinaryService: service(now, usual), lineRouteIds: Object.fromEntries(Object.keys(now).map(l => [l, [`new-${l}`]])) });
    expect(reds(summary(usual), next)).toEqual([]);
  });
});

describe('a whole agency on holiday service', () => {
  const half = Object.fromEntries(Object.entries(net(10)).map(([l]) => [l, [25, 40, 30] as DayTrips]));
  it('a sharp drop and halved frequencies pass when the ordinary weeks keep them', () => {
    const flags = gate(summary(net(10)), summary(half, { ordinaryService: service(half, net(10)) }));
    expect(flags.filter(f => f.level === 'red')).toEqual([]);
    expect(flags.filter(f => f.flag === 'drop' || f.flag === 'headway-shift').map(f => f.level)).toEqual(['yellow', 'yellow']);
  });
  it('are held when the ordinary weeks are cut too', () => {
    expect(reds(summary(net(10)), summary(half, { ordinaryService: service(half, half) }))).toEqual(['drop', 'headway-shift']);
  });
  it('are held when the output loses trips the file has this week', () => {
    expect(reds(summary(net(10)), summary(half, { ordinaryService: service(net(10), net(10)) }))).toContain('drop');
  });
  it('a Sunday cut that lasts is held (COAST 43, 14 to 1)', () => {
    const live = { '43': [20, 20, 14] as DayTrips, '2': [30, 30, 10] as DayTrips };
    const cut = { '43': [20, 20, 1] as DayTrips, '2': [30, 30, 10] as DayTrips };
    expect(reds(summary(live), summary(cut, { ordinaryService: service(cut, cut) }))).toEqual(['drop']);
  });
  it('a day type out this week passes only when the ordinary weeks keep it', () => {
    const noSunday = Object.fromEntries(Object.keys(net(10)).map(l => [l, [60, 40, 0] as DayTrips]));
    expect(reds(summary(net(10)), summary(noSunday, { ordinaryService: service(noSunday, net(10)) }))).toEqual([]);
    expect(reds(summary(net(10)), summary(noSunday, { ordinaryService: service(noSunday, noSunday) }))).toContain('day-lost');
  });
  it('January: service back to ordinary passes against a live holiday week', () => {
    const live = summary(half, { ordinaryService: service(half, net(10)) });
    expect(reds(live, summary(net(10), { ordinaryService: service(net(10), net(10)) }))).toEqual([]);
  });
});

it('an output with no evidence is judged as before', () => {
  expect(reds(summary(usual), summary(without(usual, '126')))).toEqual(['line-lost']);
});
