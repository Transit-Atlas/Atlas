import { describe, expect, it } from 'vitest';
import { type DirectionTrip } from '../tripSets';
import { stampStretchShadow } from '../tripSetShadow';
import { directionStretches } from '../stretchDirections';
import { directionHourly, directionStretch } from '../../shared/measuringStop';
import { MAIN_STRETCH_FIRST_FIELD, MAIN_STRETCH_HOURLY_FIELD, MAIN_STRETCH_LAST_FIELD } from '../../shared/routeReadingFields';

const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let m = from; m <= to; m += step) out.push(m); return out; };

/**
 * CIV-4561 (CIV-3534 Phase 4): every row of a direction with a main stretch carries that stretch's values as their own
 * fields, beside the existing ones. Fixture: a trunk every 10 with two branches every 20 off it.
 */
describe('main-stretch row fields (CIV-4561, CIV-4562)', () => {
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 10 }, (_, i) => `t${i}`);
  const east = Array.from({ length: 6 }, (_, i) => `e${i}`);
  const west = Array.from({ length: 6 }, (_, i) => `w${i}`);
  trunk.forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4]));
  east.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * 0.01, -79.36]));
  west.forEach((id, i) => coords.set(id, [43.7 + (i + 1) * 0.01, -79.44]));
  const stamp = () => {
    const trips: DirectionTrip[] = [];
    const add = (prefix: string, stops: string[], starts: number[]) => {
      for (const m of starts) trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i })) });
    };
    add('e', [...trunk, ...east], every(360, 1320, 20));
    add('w', [...trunk, ...west], every(370, 1320, 20));
    const d = directionStretches('A::1', trips, id => coords.get(id));
    const rows = [
      { properties: { dirId: '1', stopOrder: [...trunk, ...east] } as Record<string, unknown> },
      { properties: { dirId: '1', stopOrder: [...trunk, ...west] } as Record<string, unknown> },
    ];
    const run = () => stampStretchShadow(rows, new Map([['A::1::Weekday', d]]), f => ({ group: 'A', dirId: f.properties.dirId as string, day: 'Weekday' }), f => f.properties.stopOrder as string[]);
    run();
    return { d, rows: rows.map(r => r.properties), again: () => { run(); return rows.map(r => r.properties); } };
  };

  it('the fixture has a main stretch with an hourly series', () => {
    const { d, rows } = stamp();
    expect(d.main).toBeTruthy();
    for (const p of rows) expect(directionHourly(p)).toBeTruthy();
  });

  it('each row carries the main stretch\'s hourly series, the same as its stretch slot', () => {
    const { rows } = stamp();
    for (const p of rows) expect(p[MAIN_STRETCH_HOURLY_FIELD]).toEqual(directionHourly(p));
    // The trunk runs every 10 (two branches every 20, offset): its busy hours read 10.
    expect(Object.values(rows[0][MAIN_STRETCH_HOURLY_FIELD] as Record<number, number>)).toContain(10);
  });

  it('CIV-4562: each row carries the main stretch\'s first and last departure at its reference stop', () => {
    const { rows } = stamp();
    for (const p of rows) {
      const span = directionStretch(p)?.span;
      expect(span?.first).toBeTypeOf('number');
      expect(p[MAIN_STRETCH_FIRST_FIELD]).toBe(span?.first);
      expect(p[MAIN_STRETCH_LAST_FIELD]).toBe(span?.last);
    }
    // Read at the trunk's reference stop, 5 minutes in (t5): the first east trip (6:00 start) and the last (22:00 start).
    expect(directionStretch(rows[0])?.refStop).toBe('t5');
    expect([rows[0][MAIN_STRETCH_FIRST_FIELD], rows[0][MAIN_STRETCH_LAST_FIELD]]).toEqual([365, 1325]);
  });

  it('adds the field only: stamping again gives the same rows, and no row gains headwayByHour from it', () => {
    const { rows, again } = stamp();
    const first = structuredClone(rows);
    expect(again()).toEqual(first);
    for (const p of rows) expect(p.headwayByHour).toBeUndefined();
  });
});
