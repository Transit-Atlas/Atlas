// CIV-6050: an output remembers the lines a holiday or break week left out, so a later file without them is held. Invented
// figures, in the shapes of Guelph (a December file that ends January 2) and LADOT (21 lines end December 31).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { weekdayServicesWithoutTrips } from '../feedDates.js';
import { ordinaryServiceByLine } from '../ordinaryService.js';
import { DAY_NAMES, pickRiderWeek } from '../serviceDays.js';
import { acceptRecordedCalendarSwitch, carriedServiceOf, evaluateAgency, summarizeArtifact, withCarriedService, type ArtifactSummary } from '../releaseDiff.js';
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
const usual = net(10);
const holiday = without(usual, '8', '9', '10');
/** What goes live: the output with what it carries on from the one before. */
const publish = (live: ArtifactSummary, next: ArtifactSummary): ArtifactSummary => {
  const carriedService = carriedServiceOf(live, next);
  return carriedService ? { ...next, carriedService } : next;
};
const january = (lines: Lines) => summary(lines, { ordinaryService: service(lines, lines), builtFeed: 'january' });


describe('lines out for a holiday week', () => {
  const live = publish(summary(usual), summary(holiday, { ordinaryService: service(holiday, usual) }));

  it('are remembered with their ordinary trips, ids and ends', () => {
    expect(live.carriedService).toEqual({ out: Object.fromEntries(['8', '9', '10'].map(l => [l, { trips: [60, 40, 30], routeIds: [`r${l}`], ends: ['0,0|1,1'] }])) });
  });
  it('are held, every one named, when the January file never has them', () => {
    const flags = gate(live, january(holiday));
    expect(flags.filter(f => f.level === 'red').map(f => f.flag)).toContain('line-lost');
    for (const l of ['8', '9', '10']) expect(flags.find(f => f.flag === 'line-lost')?.message).toContain(`${l} not in the feed`);
  });
  it('raise nothing once they run again, and are no longer remembered', () => {
    expect(reds(live, january(usual))).toEqual([]);
    expect(carriedServiceOf(live, january(usual))).toBeNull();
  });
  it('stay remembered through a second holiday week, and pass when renamed', () => {
    const second = publish(live, summary(holiday, { ordinaryService: service(holiday, usual) }));
    expect(second.carriedService).toEqual(live.carriedService);
    const { '8': eight, ...rest } = usual;
    const renamed = january({ ...rest, '8X': eight });
    expect(reds(second, { ...renamed, lineRouteIds: { ...renamed.lineRouteIds, '8X': ['r8'] } })).toEqual([]);
  });
  it('are held even where their last date in the old file had passed before it ended', () => {
    const dated = { ...live, routeLastDates: { r8: '20261218', r9: '20261218', r10: '20261218' } };
    const flags = evaluateAgency({ slug: 'x', live: dated, next: january(holiday), service: { start: '20270103', end: '20270430', liveFeedExpiry: '20270102' }, allowMissingLive: false }, [], '20270104');
    expect(flags.filter(f => f.level === 'red').map(f => f.flag)).toContain('line-lost');
  });
});

describe('a December file issued again during the holidays', () => {
  const live = publish(summary(usual, { builtFeed: 'december' }), summary(holiday, { ordinaryService: service(holiday, {}), builtFeed: 'december' }));
  const again = summary(holiday, { ordinaryService: service(holiday, {}), builtFeed: 'december 24' });

  it('is not held for a line already out, which stays remembered until a file can say', () => {
    expect(reds(live, again)).toEqual([]);
    expect(gate(live, again).find(f => f.flag === 'line-lost')?.message).toContain('8 still out for a holiday or a break');
    expect(Object.keys(publish(live, again).carriedService?.out ?? {})).toEqual(['8', '9', '10']);
    expect(reds(publish(live, again), january(holiday))).toContain('line-lost');
  });
  it('is held for a line still on the live map', () => {
    const fewer = without(holiday, '7');
    expect(reds(live, summary(fewer, { ordinaryService: service(fewer, {}), builtFeed: 'december 24' }))).toContain('line-lost');
  });
  it('a line the January file itself ends passes, listed, and is no longer looked for', () => {
    const ended = { ...january(without(usual, '8')), endedRoutes: { r8: { service: 'w', end: '20270115' } } };
    const dates = { start: '20261201', end: '20270430', liveFeedExpiry: '20270102' };
    const flags = evaluateAgency({ slug: 'x', live, next: ended, service: dates, allowMissingLive: false }, [], '20270118');
    expect(flags.filter(f => f.level === 'red')).toEqual([]);
    expect(flags.find(f => f.flag === 'line-lost')?.message).toContain('before the feed ends 20270430');
    expect(carriedServiceOf(live, ended, dates)).toBeNull();
  });
  it('a hold says when the live map still shows a holiday or a break, and not otherwise', () => {
    const note = 'the live map still shows a holiday or break week';
    const red = (l: ArtifactSummary) => gate(l, january(holiday)).filter(f => f.level === 'red');
    expect(red({ ...live, unusualWeek: 'holiday' }).length).toBeGreaterThan(0);
    expect(red({ ...live, unusualWeek: 'holiday' }).every(f => f.message.includes(note))).toBe(true);
    // Lines remembered in an ordinary week (a summer route) are no holiday.
    expect(red(live).length).toBeGreaterThan(0);
    expect(red(live).some(f => f.message.includes(note))).toBe(false);
  });
});

describe('a December file that ends before its next ordinary week', () => {
  const december = summary(usual, { builtFeed: 'december' });
  const read = (shown: Lines, filed = shown) => summary(shown, { ordinaryService: service(filed, {}), builtFeed: 'december' });

  it('passes when it is the file live was built from, each line listed', () => {
    const flags = gate(december, read(holiday));
    expect(flags.filter(f => f.level === 'red')).toEqual([]);
    expect(flags.find(f => f.flag === 'line-lost')?.message).toContain('8 not running this week in the same feed file');
  });
  it('is held when it is another file, or the output loses trips the file has', () => {
    expect(reds(december, { ...read(holiday), builtFeed: 'other' })).toContain('drop');
    const half = Object.fromEntries(Object.entries(holiday).map(([l, t]) => [l, t.map(n => n / 2) as DayTrips]));
    expect(reds(december, read(half, holiday))).toContain('drop');
  });
  it('remembers every line\'s ordinary trips, so a January file with half the service is held', () => {
    const live = publish(december, read(holiday));
    expect(Object.keys(live.carriedService?.ordinary ?? {})).toHaveLength(10);
    expect(reds(live, january(usual))).toEqual([]);
    // Every line is back at its holiday level: no line is lost and nothing falls from the live map.
    const thin = Object.fromEntries(Object.keys(usual).map(l => [l, [30, 20, 15] as DayTrips]));
    const thinLive = publish(december, read(thin));
    expect(reds(thinLive, january(thin))).toEqual(['ordinary-drop']);
  });
});

it('a file that runs on without the lines is held, though live came from it (LADOT)', () => {
  const next = summary(holiday, { ordinaryService: service(holiday, holiday), builtFeed: 'december' });
  expect(reds(summary(usual, { builtFeed: 'december' }), next)).toEqual(['drop']);
});

describe('the route file', () => {
  it('holds what is carried, and reads the same without it', () => {
    const geojson = '{"type":"FeatureCollection","atlasSchemaVersion":2,"features":[]}';
    const carried = { out: { '8': { trips: [60, 40, 30] as DayTrips, routeIds: ['r8'], ends: ['0,0|1,1'] } } };
    expect(summarizeArtifact(withCarriedService(geojson, carried), null).carriedService).toEqual(carried);
    expect(withCarriedService(geojson, null)).toBe(geojson);
  });
});

it('publish lets through the week change the refresh recorded, and only for that refresh', () => {
  const red = { slug: 'x', flag: 'headway-shift' as const, level: 'red' as const, message: 'm' };
  const match = { live: 'a', next: 'b', refreshedAt: '2026-12-21' };
  expect(acceptRecordedCalendarSwitch([red], [{ slug: 'x', lastRefreshedAt: '2026-12-21', calendarSwitchMatch: match }])[0].level).toBe('yellow');
  expect(acceptRecordedCalendarSwitch([red], [{ slug: 'x', lastRefreshedAt: '2026-12-28', calendarSwitchMatch: match }])[0].level).toBe('red');
});

// CIV-6258 holds a feed that lists weekday service and has no weekday trip (Moose Jaw). An agency closed for the week has none
// this week either, with its weekday trips later in the same file.
describe('a week with no weekday trips at all', () => {
  it('NC State, December 28-31: closed, so neither weekday-empty nor a lost line holds it', () => {
    const f = (JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/running-week-6050.json'), 'utf8')) as Record<string, { region: string; calendar: string[][]; dates: string[][]; routes: Record<string, string>; counts: [string, string, number][] }>)['ncsu-wolfline'];
    const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    const tables = {
      calendar: f.calendar.map(([service_id, start_date, end_date, on]) => ({ service_id, start_date, end_date, ...Object.fromEntries(DAYS.map((d, i) => [d, on[i]])) })),
      calendarDates: f.dates.map(([service_id, date, exception_type]) => ({ service_id, date, exception_type })),
      trips: f.counts.flatMap(([service_id, route_id, n]) => Array.from({ length: n }, () => ({ service_id, route_id }))),
    } as never as Parameters<typeof weekdayServicesWithoutTrips>[0] & Pick<Parameters<typeof ordinaryServiceByLine>[0], 'calendar' | 'calendarDates' | 'trips'>;
    const { week } = pickRiderWeek({ ...tables, anchor: '20261228', runningWeek: true, region: f.region } as never);
    const lines = ordinaryServiceByLine({ ...tables, routes: Object.entries(f.routes).map(([route_id, route_short_name]) => ({ route_id, route_short_name })), weekDates: DAY_NAMES.map(d => week.dates[d]), region: f.region });
    const of = (k: 'now' | 'ordinary') => Object.fromEntries(Object.entries(lines).map(([l, s]) => [l, s[k]]));
    const live = summary(of('ordinary')), next = summary(of('now'), { ordinaryService: lines, unusualWeek: 'holiday' });
    expect(live.dayFeatures!.Weekday).toBeGreaterThan(0);
    expect(next.dayFeatures!.Weekday).toBe(0);
    expect(weekdayServicesWithoutTrips(tables, '20261228')).toEqual([]);
    const held = evaluateAgency({ slug: 'ncsu-wolfline', live, next, allowMissingLive: false, service: { weekdayWithoutTrips: weekdayServicesWithoutTrips(tables, '20261228') } }, [], '20261228').filter(x => x.level === 'red');
    expect(held).toEqual([]);
  });
});
