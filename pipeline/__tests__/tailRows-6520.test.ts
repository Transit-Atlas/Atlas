import { describe, expect, it } from 'vitest';
import { type DirectionTrip } from '../tripSets';
import { stampStretchShadow } from '../tripSetShadow';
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
  second.forEach((id, i) => coords.set(id, [43.62 + i * 0.01, -79.5]));
  const morningTimes = every(330, 660, 30);
  const laterTimes = every(690, 1440, 30);
  const stamp = (laterEndsAtTerminus: boolean) => {
    const trips: DirectionTrip[] = [];
    const add = (prefix: string, stops: string[], starts: number[]) => { for (const m of starts) trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i, final: i === stops.length - 1 })) }); };
    add('m', [...first, ...morning, ...second], morningTimes);
    add('l', [...first, ...later, ...(laterEndsAtTerminus ? second : second.slice(0, -1))], laterTimes);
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
});
