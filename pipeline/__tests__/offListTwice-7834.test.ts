import { describe, expect, it } from 'vitest';
import { addOffListDepartures, markOffListCounted } from '../loneTripStops';
import { keptRowWords } from '../../shared/keptRowWords';
import type { ShapeProperties } from '../../shared/routeProperties';

// CIV-7834: a row with its own count at a stop but no stopOrder took all its trips there again as lone ones, unmarked, and the
// stop card added the two.
const st = (stop_id: string, seq: number, t: string) => ({ stop_id, stop_sequence: seq, departure_time: t });
const slot = { shortName: 'R', dirId: '1', day: 'Saturday' };
const m = (h: number, min: number) => h * 60 + min;
const run = (rows: { properties: Record<string, unknown> }[], leave: string[], own: number[]) => {
  const groups = new Map(leave.map((_, i) => [`t${i}`, [{ shortName: 'R', dirId: '1', dayType: 'Saturday', inGroup: true }]]));
  const times = new Map(leave.map((t, i) => [`t${i}`, [st('a', 1, t), st('b', 2, '26:00:00')]]));
  const slots = rows.map(r => [r, slot] as [typeof r, typeof slot]);
  addOffListDepartures(slots, groups, times);
  markOffListCounted(slots, () => new Map([['a', own]]));
};
const row = (counts?: Record<string, number>, extra = {}) => ({ properties: { routeId: 'R', directionId: 1, day: 'Saturday', headsign: 'B', ...(counts && { stopOwnDepartures: { a: counts } }), ...extra } as Record<string, unknown> });
const words = (r: ReturnType<typeof row>, period: 'late' | 'pmPeak') => {
  const p = r.properties as unknown as ShapeProperties;
  return keptRowWords(p, period, 'Irregular', undefined, p.stopLoneDepartures?.a, p.stopOwnDepartures?.a?.[period], p.stopLoneInOwn?.a).replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
};

describe('a trip counts once at a stop the row counts but does not list (CIV-7834)', () => {
  it('Clinton to Mukilteo, 11 PM-2 AM: 2 boats leave, so 2 trips, not 4', () => {
    const r = row({ late: 2 });
    run([r], ['23:30:00', '24:35:00'], [m(23, 30), m(24, 35)]);
    expect(r.properties.stopLoneInOwn).toEqual({ a: [m(23, 30), m(24, 35)] });
    expect(words(r, 'late')).toBe('2 trips from 11 PM–1 AM');
  });

  it('Montgomery 2, Saturday 3-7 PM: a trip its own count lacks still adds, so 3 and not 2', () => {
    const r = row({ pmPeak: 2 });
    run([r], ['15:00:00', '16:30:00', '18:00:00'], [m(15, 0), m(16, 30)]);
    expect(r.properties.stopLoneInOwn).toEqual({ a: [m(15, 0), m(16, 30)] });
    expect(words(r, 'pmPeak')).toBe('3 trips from 3–5 PM and 6–7 PM');
  });

  it('a stop some row lists is left as it was, marked or not', () => {
    const r = row({ pmPeak: 2 }, { stopOrder: ['a', 'b'], stopLoneDepartures: { a: [m(15, 0)] } });
    run([r], ['15:00:00', '16:30:00'], [m(15, 0), m(16, 30)]);
    expect(r.properties.stopLoneInOwn).toBeUndefined();
  });

  it('a lone trip its own count lacks is never marked', () => {
    const r = row({ pmPeak: 1 });
    run([r], ['15:00:00', '16:30:00'], [m(17, 0)]);
    expect(r.properties.stopLoneInOwn).toBeUndefined();
  });

  it('a row with no count of its own there keeps its trips unmarked', () => {
    const r = row();
    run([r], ['15:00:00', '16:30:00'], [m(15, 0)]);
    expect(r.properties.stopLoneDepartures).toEqual({ a: [m(15, 0), m(16, 30)] });
    expect(r.properties.stopLoneInOwn).toBeUndefined();
  });

  it('marks the other row to the same destination too, since the card adds the two', () => {
    const holder = row(undefined, { stopLoneDepartures: { a: [m(15, 0)] } }), other = row({ pmPeak: 2 });
    run([holder, other], ['15:00:00', '16:30:00'], [m(15, 0), m(16, 30)]);
    expect(holder.properties.stopLoneInOwn).toBeUndefined();
    expect(other.properties.stopLoneInOwn).toEqual({ a: [m(15, 0), m(16, 30)] });
  });
});
