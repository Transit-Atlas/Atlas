import { describe, expect, it } from 'vitest';
import { countArtifacts, outputDropRefusal } from '../dropGuard.js';

/** CIV-6762: the drop guard counts physical stops, not stop ids. Cases shaped on the live releases of 2026-12-21. */
interface Stop { id: string; name: string; code?: string; parent?: string; lat: number; lon?: number }

const artifact = (stops: Stop[], served: Stop[] = stops) => {
  const lon = (s: Stop) => s.lon ?? -75.7;
  const features = [
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { routeId: 'r', routeShortName: '1', day: 'Weekday', departuresInDay: 50, stopOrder: served.map(s => s.id) } },
    ...stops.map(s => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [lon(s), s.lat] },
      properties: { stopId: s.id, stopName: s.name, stopCode: s.code ?? null, ...(s.parent ? { parentStation: s.parent } : {}) },
    })),
  ];
  const index = Object.fromEntries(served.map(s => [s.id, { name: s.name, lat: s.lat, lon: lon(s) }]));
  return countArtifacts(JSON.stringify({ type: 'FeatureCollection', features }), JSON.stringify(index));
};
/** `n` stops about 330 m apart, with ids and a small position shift of their own. */
const street = (n: number, idOf: (i: number) => string, shift = 0): Stop[] =>
  Array.from({ length: n }, (_, i) => ({ id: idOf(i), name: `Stop ${i}`, code: String(1000 + i), lat: 45 + i * 0.003 + shift }));

describe('drop guard counts physical stops (CIV-6762)', () => {
  const oldIds = street(100, i => `WI${i}`);
  const newIds = street(100, i => `${i}`, 0.0001); // renumbered, and drawn about 11 m away

  it('a renumbered timetable is not a fall: old and new ids together, then the new ones alone (OC Transpo 9,709 to 5,432)', () => {
    const both = artifact([...oldIds, ...newIds]);
    const after = artifact(newIds);
    expect([both.stops, both.stopsServed, after.stops]).toEqual([100, { Weekday: 100 }, 100]);
    expect(outputDropRefusal(both, after)).toBeNull();
  });

  it('a real fall is still refused, with the doubled ids in the live data or without', () => {
    const after = artifact(newIds.slice(0, 70));
    for (const live of [artifact(oldIds), artifact([...oldIds, ...newIds])]) {
      expect(outputDropRefusal(live, after)).toMatch(/stops 100 -> 70.*Weekday stopsServed 100 -> 70/);
    }
  });

  it('a real fall hidden by doubled ids is refused: 100 stops, then 60 under two ids each', () => {
    const after = artifact([...oldIds.slice(0, 60), ...newIds.slice(0, 60)]);
    expect(after.stops).toBe(60);
    expect(outputDropRefusal(artifact(oldIds), after)).toMatch(/stops 100 -> 60/);
  });

  it('a stop and its own station record count once (RTC), and losing the records is not a fall', () => {
    const stops = street(50, i => `0:${i}`).map((s, i) => ({ ...s, parent: `1:${i}` }));
    const records = street(50, i => `1:${i}`).map(s => ({ ...s, code: undefined }));
    const live = artifact([...stops, ...records]);
    expect([live.stops, live.stopsServed]).toEqual([50, { Weekday: 50 }]);
    expect(outputDropRefusal(live, artifact(street(50, i => `0:${i}`)))).toBeNull();
  });

  it('keeps stops apart that are apart: a station\'s platforms, a corner\'s poles under one code, two sides of a street, a code used far away', () => {
    const count = (stops: Stop[]) => artifact(stops).stops;
    expect(count([
      { id: 'st', name: 'Rideau', lat: 45 }, { id: 'a', name: 'Rideau', code: '3009', parent: 'st', lat: 45.0001 }, { id: 'b', name: 'Rideau', code: '3009', parent: 'st', lat: 45.0002 },
    ])).toBe(3);
    expect(count([{ id: '1STARY:4', name: 'First & Armory (NE Far Side)', code: '0001', lat: 40.1 }, { id: '1STARY:5', name: 'First & Armory (SW Corner)', code: '0001', lat: 40.1002 }])).toBe(2);
    expect(count([{ id: 'n', name: 'Main St', lat: 45 }, { id: 's', name: 'Main St', lat: 45.0002 }])).toBe(2);
    expect(count([{ id: 'x', name: 'Main St', code: '1', lat: 45 }, { id: 'y', name: 'Main St', code: '1', lat: 45.01 }])).toBe(2);
  });

  it('a stop with no code, name or position still counts by its id', () => {
    expect(countArtifacts(JSON.stringify({ features: [] }), JSON.stringify({ a: {}, b: null, c: { name: 'C' } })).stops).toBe(3);
  });
});
