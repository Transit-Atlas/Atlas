import { describe, expect, it } from 'vitest';
import { type DirectionTrip } from '../tripSets';
import { directionStretches } from '../stretchDirections';
import { rollupDirection } from '../tripSetRollups';
import { withQuietTails } from '../quietTails';

const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let m = from; m <= to; m += step) out.push(m); return out; };

/**
 * CIV-4083 (#2040): KCM 7 toward Rainier Beach. The main stretch runs every 10 and a steady side stretch (Prentice St)
 * every 30; settled rule 3 lets the slower branch set the direction, so midday read 30. Only a side stretch the agency
 * names stops counting; an unnamed route, or a name for another route, keeps today's figure.
 */
describe('quietTails (CIV-4083): a named side stretch never counts for its route\'s figure', () => {
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 12 }, (_, i) => `t${i}`);
  const side = Array.from({ length: 6 }, (_, i) => `p${i}`);
  trunk.forEach((id, i) => coords.set(id, [47.5 + i * 0.01, -122.3]));
  side.forEach((id, i) => coords.set(id, [47.5 + 11 * 0.01 + (i + 1) * 0.005, -122.29 + i * 0.005]));
  const trips: DirectionTrip[] = [];
  const add = (prefix: string, stops: string[], starts: number[]) => {
    for (const m of starts) trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i })) });
  };
  add('a', trunk, every(360, 1320, 10).filter(m => (m - 360) % 30 !== 0));
  add('b', [...trunk, ...side], every(360, 1320, 30));
  const direction = () => directionStretches('7::0', trips, id => coords.get(id));

  it('the fixture has KCM 7\'s shape: a side stretch that counts and sets midday to 30', () => {
    const d = direction();
    expect(d.tails.some(t => t.stops.includes('p3'))).toBe(true);
    expect(rollupDirection(d)?.period.midday.filterValue).toBe(30);
  });

  it('named: the side stretch stops counting, and midday reads the main stretch\'s 10', () => {
    const d = withQuietTails(direction(), '7', [{ routeShortName: '7', stopId: 'p5', reason: 'test' }]);
    expect(d.tails.find(t => t.stops.includes('p3'))?.quiet).toBe(true);
    expect(rollupDirection(d)?.period.midday.filterValue).toBe(10);
  });

  it('not named, or named for another route: the figure is unchanged', () => {
    expect(withQuietTails(direction(), '7', undefined).tails.some(t => t.quiet)).toBe(false);
    const other = withQuietTails(direction(), '7', [{ routeShortName: '8', stopId: 'p5', reason: 'test' }]);
    expect(rollupDirection(other)?.period.midday.filterValue).toBe(30);
  });
});
