import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DirectionTrip } from '../tripSets';
import { pathsTakeTurns, stampStretchShadow } from '../tripSetShadow';
import { SHARED_STOP_READING, keepsSharedWords, type SharedStopReading } from '../splitPathWords';
import { directionStretches } from '../stretchDirections';
import { PERIOD_WINDOWS } from '../stretchPeriods';

const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let m = from; m <= to; m += step) out.push(m); return out; };

/**
 * CIV-6520: OC Transpo 62 toward Stittsville has two tails that end at the same stop (the morning's Iber tail, the rest of the
 * day's Granite Ridge tail); only the first has a drawn row, so the card had no destination row from Midday on. A guard: a period
 * whose trips run only on tails no feature covers still gets the drawn row's reading.
 */
describe('a tail row reads every tail that ends at its terminus (CIV-6520)', () => {
  const coords = new Map<string, [number, number]>();
  const first = Array.from({ length: 6 }, (_, i) => `a${i}`);
  const morning = Array.from({ length: 6 }, (_, i) => `m${i}`);
  const later = Array.from({ length: 6 }, (_, i) => `l${i}`);
  const second = Array.from({ length: 6 }, (_, i) => `b${i}`);
  first.forEach((id, i) => coords.set(id, [43.5 + i * 0.01, -79.5]));
  morning.forEach((id, i) => coords.set(id, [43.56 + i * 0.01, -79.5]));
  later.forEach((id, i) => coords.set(id, [43.56 + i * 0.01, -79.44]));
  const other = Array.from({ length: 6 }, (_, i) => `o${i}`);
  other.forEach((id, i) => coords.set(id, [43.56 + i * 0.01, -79.38]));
  second.forEach((id, i) => coords.set(id, [43.62 + i * 0.01, -79.5]));
  const morningTimes = every(330, 660, 30);
  const laterTimes = every(690, 1440, 30);
  const turns = { morning: morningTimes, later: laterTimes };
  const stamp = (laterEndsAtTerminus: boolean, morningTimes = turns.morning, laterTimes = turns.later, otherTimes: number[] = []) => {
    const trips: DirectionTrip[] = [];
    const add = (prefix: string, stops: string[], starts: number[]) => { for (const m of starts) trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i, final: i === stops.length - 1 })) }); };
    add('m', [...first, ...morning, ...second], morningTimes);
    add('l', [...first, ...later, ...(laterEndsAtTerminus ? second : second.slice(0, -1))], laterTimes);
    add('o', [...first, ...other, ...second], otherTimes);
    const d = directionStretches('62::0', trips, id => coords.get(id));
    const ids = trips.map(t => t.tripId);
    const span = (id: string): [number, number] | undefined => { const t = trips.find(x => x.tripId === id)!; return [t.visits[0].minutes, t.visits[t.visits.length - 1].minutes]; };
    const row = { properties: { dirId: '0', headsign: 'Stittsville', stopOrder: [...first, ...morning, ...second], headway: 30 } as Record<string, unknown> };
    stampStretchShadow([row], new Map([['62::0::Weekday', d]]), f => ({ group: '62', dirId: f.properties.dirId as string, day: 'Weekday' }), f => f.properties.stopOrder as string[],
      () => ({ ids, span, frequencyTrip: () => false }));
    return { d, p: row.properties };
  };

  it('same terminus: every period with trips on either tail is read by the drawn row', () => {
    const { d, p } = stamp(true);
    expect(d.tails.length).toBe(2);
    expect(p.stretchRole).toBe('tail');
    const periods = (p.stretchRowPeriods as string[] | undefined) ?? [];
    const withTrips = PERIOD_WINDOWS.filter(({ key, start, end }) => key !== 'overnight' && [...morningTimes, ...laterTimes].some(x => x >= start && x < end)).map(w => w.key);
    expect(withTrips).toContain('midday');
    expect(withTrips.filter(k => !periods.includes(k))).toEqual([]);
  });

  it('the row\'s stretch counts the trips of both tails', () => {
    const { p } = stamp(true);
    const meta = p.stretchMeta as { tails: Array<{ trips: number; rows?: unknown }> };
    expect(meta.tails.find(t => t.rows != null)!.trips).toBe(morningTimes.length + laterTimes.length);
  });

  it('different terminus: the row keeps reading only its own tail', () => {
    const { p } = stamp(false);
    expect(p.stretchRowPeriods as string[] | undefined ?? []).not.toContain('pmPeak');
  });

  it('origin tails (before the main stretch) never pool: each start keeps its own trips', () => {
    const trips: DirectionTrip[] = [];
    const add = (prefix: string, stops: string[], starts: number[]) => { for (const m of starts) trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i, final: i === stops.length - 1 })) }); };
    add('m', [...morning, ...first, ...second], morningTimes);
    add('l', [...later, ...first, ...second], laterTimes);
    const d = directionStretches('62::0', trips, id => coords.get(id));
    const ids = trips.filter(t => t.tripId.startsWith('m')).map(t => t.tripId);
    const span = (id: string): [number, number] | undefined => { const t = trips.find(x => x.tripId === id)!; return [t.visits[0].minutes, t.visits[t.visits.length - 1].minutes]; };
    const row = { properties: { dirId: '0', headsign: 'Downtown', stopOrder: [...morning, ...first, ...second], headway: 30 } as Record<string, unknown> };
    stampStretchShadow([row], new Map([['62::0::Weekday', d]]), f => ({ group: '62', dirId: f.properties.dirId as string, day: 'Weekday' }), f => f.properties.stopOrder as string[],
      () => ({ ids, span, frequencyTrip: () => false }));
    const meta = row.properties.stretchMeta as { tails: Array<{ trips: number; rows?: unknown }> } | undefined;
    const own = meta?.tails.find(t => t.rows != null);
    expect(own?.trips).toBe(morningTimes.length);
  });

  it('the branch pieces read the pooled tail too, so no until/from words from the drawn path alone', () => {
    const before = process.env.ATLAS_BRANCH_READINGS;
    process.env.ATLAS_BRANCH_READINGS = '1';
    try {
      const { p } = stamp(true);
      const pieces = (p.pieceReadings as { pieces: Array<{ kind: string; index: number; periods?: Record<string, { until?: number }> }> } | undefined)?.pieces ?? [];
      const own = pieces.find(x => x.kind === 'branch' && x.index === (p.stretchIndex as number));
      expect(own).toBeDefined();
      expect(own!.periods?.midday?.until).toBeUndefined();
      expect(pieces.filter(x => x.kind === 'branch' && x.index !== (p.stretchIndex as number) && (x as { to?: string }).to != null)).toEqual([]);
    } finally {
      if (before === undefined) delete process.env.ATLAS_BRANCH_READINGS; else process.env.ATLAS_BRANCH_READINGS = before;
    }
  });

  // HRT 26 toward TCC Virginia Beach: two paths, a bus every 60 min on each all day, half an hour apart where they meet.
  const alternate = { a: every(375, 1095, 60), b: every(405, 1065, 60) };

  it('paths with buses over the same hours: the row keeps its own path\'s trips and stop (HRT 26)', () => {
    const { p } = stamp(true, alternate.a, alternate.b);
    const own = (p.stretchMeta as { tails: Array<{ trips: number; refStop?: string; rows?: unknown }> }).tails.find(t => t.rows != null)!;
    expect(own.trips).toBe(alternate.a.length);
    expect(first).not.toContain(own.refStop);
  });

  it('paths that take turns are still read as one, even within one part of the day (OC Transpo 62 at midday)', () => {
    const { p } = stamp(true, every(330, 699, 30), every(730, 1440, 30));
    const own = (p.stretchMeta as { tails: Array<{ trips: number; rows?: unknown }> }).tails.find(t => t.rows != null)!;
    expect(own.trips).toBe(every(330, 699, 30).length + every(730, 1440, 30).length);
  });

  it('paths that swap in blocks and back are still read as one (MiWay 90)', () => {
    const [a, b] = [[...every(330, 930, 30), ...every(1230, 1410, 30)], every(960, 1200, 30)];
    const { p } = stamp(true, a, b);
    expect((p.stretchMeta as { tails: Array<{ trips: number; rows?: unknown }> }).tails.find(t => t.rows != null)!.trips).toBe(a.length + b.length);
  });

  it('paths that alternate in pairs keep their own trips: together they would show too much service', () => {
    const a = every(360, 1080, 120).flatMap(m => [m, m + 30]), b = every(420, 1020, 120).flatMap(m => [m, m + 30]);
    const { p } = stamp(true, a, b);
    expect((p.stretchMeta as { tails: Array<{ trips: number; rows?: unknown }> }).tails.find(t => t.rows != null)!.trips).toBe(a.length);
  });

  // Overstating is worse than understating, so two late buses on another path don't join it: the row's last bus reads early. No route
  // in the December 24 trial builds has this shape; Kalamazoo 8's is the closest.
  it('two late buses on another path: the row keeps its own path\'s trips', () => {
    const a = every(330, 1200, 30), { p } = stamp(true, a, [1230, 1260]);
    // Two buses in 32 are too few to split the direction: the row's whole path is its main stretch, read at a stop the late two never pass.
    const { main, tails } = p.stretchMeta as { main: { trips: number; refStop: string }; tails: unknown[] };
    expect([p.stretchRole, tails.length, main.trips]).toEqual(['main', 0, a.length]);
    expect(morning).toContain(main.refStop);
  });

  it('three paths where only two take turns: none are joined, as the other two alternate', () => {
    const a = every(330, 660, 30), [b, o] = [every(690, 1410, 60), every(720, 1380, 60)], { d, p } = stamp(true, a, b, o);
    expect(d.tails.length).toBe(3);
    expect((p.stretchMeta as { tails: Array<{ trips: number; rows?: unknown }> }).tails.find(t => t.rows != null)!.trips).toBe(a.length);
  });

  it('two alternating paths: the row keeps its own path and the card is told they are apart; never where they take turns', () => {
    const { p } = stamp(true, every(360, 1440, 40), every(380, 1500, 40));
    expect((p.stretchMeta as { tails: Array<{ trips: number; rows?: unknown }> }).tails.find(t => t.rows != null)!.trips).toBe(every(360, 1440, 40).length);
    expect(typeof p.splitPathStop).toBe('string');
    expect(stamp(true).p.splitPathStop).toBeUndefined();
  });

  it('pathsTakeTurns: each block at least three buses, never one path counted twice', () => {
    const path = (...at: number[]) => new Set(at.map(String));
    const times = (ids: Set<string>) => [...ids].map(Number);
    const turns = (...paths: Array<Set<string>>) => pathsTakeTurns(paths, times);
    expect(turns(path(1, 2, 3), path(4, 5, 6))).toBe(true);
    expect(turns(path(1, 2, 3, 7, 8, 9), path(4, 5, 6))).toBe(true);
    expect(turns(path(1, 3, 5), path(2, 4, 6))).toBe(false);
    expect(turns(path(1, 2, 5, 6), path(3, 4, 7, 8))).toBe(false);
    expect(turns(path(1, 2, 3, 6, 7, 8), path(4, 5))).toBe(false);
    expect(turns(path(1, 2, 3, 7, 8), path(4, 5, 6))).toBe(false);
    expect(turns(path(1, 2, 3), path(4, 5, 6), path(7, 8, 9))).toBe(true);
    expect(turns(path(1, 2, 3), path(4, 6, 8), path(5, 7, 9))).toBe(false);
    expect(turns(path(1, 2, 3), path(2, 3))).toBe(true);
  });
});

/**
 * CIV-6520 (Strategy, 2026-12-24): Pace 381 toward Moraine Valley, weekend evenings. Its buses run every 15, slow to every 24 or 25 after 9 PM and
 * the last leaves its own path about 10:40. Read at the path's own stop, 23 minutes further along, the line said "every 15 min" and hid both.
 */
describe('a path\'s own stop never hides a slowdown or an end the shared stop shows (Pace 381)', () => {
  type Fixture = { paths: string[][]; coords: Record<string, [number, number]>; days: Record<string, Array<[number, number[]]>> };
  const pace = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/pace-381-weekend-6520.json'), 'utf8')) as Fixture;
  const stamp = (day: string) => {
    const trips: DirectionTrip[] = pace.days[day].map(([path, at], n) => ({ tripId: `${path}-${n}`, visits: pace.paths[path].map((stopId, i) => ({ stopId, minutes: at[i], final: i === at.length - 1 })) }) as DirectionTrip);
    const d = directionStretches('381::1', trips, id => pace.coords[id]);
    const long = pace.paths.findIndex(p => p.length === 85);
    const ids = trips.filter(t => t.tripId.startsWith(`${long}-`)).map(t => t.tripId);
    const span = (id: string): [number, number] | undefined => { const t = trips.find(x => x.tripId === id)!; return [t.visits[0].minutes, t.visits[t.visits.length - 1].minutes]; };
    const row = { properties: { dirId: '1', headsign: 'Moraine Valley Community College', stopOrder: pace.paths[long], headway: 15 } as Record<string, unknown> };
    stampStretchShadow([row], new Map([[`381::1::${day}`, d]]), f => ({ group: '381', dirId: f.properties.dirId as string, day }), f => f.properties.stopOrder as string[], () => ({ ids, span, frequencyTrip: () => false }));
    return row.properties;
  };
  const before = process.env.ATLAS_BRANCH_READINGS;
  beforeAll(() => { process.env.ATLAS_BRANCH_READINGS = '1'; });
  afterAll(() => { if (before === undefined) delete process.env.ATLAS_BRANCH_READINGS; else process.env.ATLAS_BRANCH_READINGS = before; });

  it.each([['Saturday', 1337, 18], ['Sunday', 1327, 17]])('%s evening: the row carries the shared stop\'s line, which names the end, beside its own', (day, until, pace15) => {
    const p = stamp(day as string);
    const pieces = (p.pieceReadings as { pieces: Array<{ kind: string; index: number; refStop: string; periods: Record<string, { t: string; v?: number; every?: number; until?: number }> }> }).pieces;
    expect(pieces.find(x => x.kind === 'branch' && x.index === p.stretchIndex)!.refStop).toBe('381w0409');
    const shared = p[SHARED_STOP_READING] as SharedStopReading;
    expect(shared.piece!.evening).toMatchObject({ t: 'tail', every: pace15, until });
    expect(keepsSharedWords('every 15 min', `every ${pace15} min until 10:17 PM`)).toBe(true);
  });
});
