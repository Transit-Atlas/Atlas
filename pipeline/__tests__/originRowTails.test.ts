import { describe, expect, it } from 'vitest';
import { type DirectionTrip } from '../tripSets';
import { stampStretchShadow } from '../tripSetShadow';
import { directionStretches } from '../stretchDirections';
import { stretchRowFeatures } from '../../shared/stretchCard';
import type { ShapeProperties } from '../../shared/routeProperties';

const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let m = from; m <= to; m += step) out.push(m); return out; };

/**
 * CIV-4511: two "from <origin>" rows whose lines meet partway. TTC 52 eastbound: Westwood runs 15 stops of its own, the Airport
 * only a short start; both then run one stretch (tail 1) to the trunk. The longest covered tail gave both rows tail 1, and the
 * card keeps one row per role and index, so "from Airport" never showed.
 */
describe('origin rows stand for distinct tails (CIV-4511, TTC 52 eastbound)', () => {
  const coords = new Map<string, [number, number]>();
  const westwood = Array.from({ length: 6 }, (_, i) => `w${i}`);
  const airport = ['a0'];
  const shared = Array.from({ length: 9 }, (_, i) => `x${i}`);
  const trunk = Array.from({ length: 10 }, (_, i) => `t${i}`);
  westwood.forEach((id, i) => coords.set(id, [43.5 + i * 0.01, -79.5]));
  airport.forEach(id => coords.set(id, [43.54, -79.52]));
  shared.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.5]));
  trunk.forEach((id, i) => coords.set(id, [43.7 + i * 0.01, -79.5]));
  const stamp = (labelled = true) => {
    const trips: DirectionTrip[] = [];
    const add = (prefix: string, stops: string[], starts: number[]) => { for (const m of starts) trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i })) }); };
    add('w', [...westwood, ...shared, ...trunk], every(360, 1320, 20));
    add('a', [...airport, ...shared, ...trunk], every(370, 1320, 20));
    add('t', trunk, every(365, 1320, 15));
    const d = directionStretches('52::0', trips, id => coords.get(id));
    const row = (variant: string, stops: string[]) => ({ properties: { dirId: '0', headsign: 'Lawrence', routeVariant: labelled ? variant : null, stopOrder: stops, headway: 10 } as Record<string, unknown> });
    const rows = [row('from Airport', [...airport, ...shared, ...trunk]), row('from Westwood', [...westwood, ...shared, ...trunk])];
    stampStretchShadow(rows, new Map([['52::0::Weekday', d]]), f => ({ group: '52', dirId: f.properties.dirId as string, day: 'Weekday' }), f => f.properties.stopOrder as string[]);
    return { d, rows: rows.map(r => r.properties) };
  };

  it('the fixture has TTC 52\'s shape: Westwood covers its own tail and the shared one, the Airport only the shared one', () => {
    const { d, rows } = stamp();
    const covers = rows.map(p => p.stretchCovers as number[]);
    expect(d.tails.length).toBeGreaterThanOrEqual(2);
    expect(covers[0].filter(c => typeof c === 'number').length).toBeLessThan(covers[1].filter(c => typeof c === 'number').length);
  });

  it('each origin row gets its own role and index, and the card keeps one row per origin', () => {
    const { rows } = stamp();
    expect(rows.every(p => p.stretchRole === 'tail')).toBe(true);
    expect(new Set(rows.map(p => `${p.stretchRole}:${p.stretchIndex}`)).size).toBe(2);
    expect(stretchRowFeatures(rows as unknown as ShapeProperties[], 'all').map(p => p.routeVariant).sort()).toEqual(['from Airport', 'from Westwood']);
  });

  it('rows that are not origin rows keep the longest covered tail, as before', () => {
    const { d, rows } = stamp(false);
    const shared = d.tails.findIndex(t => t.stops.includes('x3'));
    expect(rows.map(p => p.stretchIndex)).toEqual([shared, shared]);
  });
});
