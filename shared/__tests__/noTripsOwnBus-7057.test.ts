import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { ownBusWords } from '../routeCardSetOffRows';

const row = (over: Partial<ShapeProperties>) => ({ headsign: "Tunney's Pasture", directionId: 1, day: 'Saturday', stopOrder: ['a', 'b', 'c'], ...over }) as unknown as ShapeProperties;
const stops = [{ type: 'Feature', geometry: null, properties: { stopId: 'c', stopName: 'Pasture Station' } }] as unknown as GeoJSON.Feature[];
const said = (rows: ShapeProperties[], shared = false) => ownBusWords(rows[0], rows, stops, shared, 'overnight', 'Irregular')?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ') ?? null;

// Strategy, 2026-12-26: the list of rows that say "No trips from ..." while one of their own buses leaves in that part of the day must be empty.
describe('CIV-7057: a row with a bus of its own never says "No trips"', () => {
  it('gives the trip where only the published starts hold it (OC Transpo 56, Saturday 2-6 AM)', () => {
    expect(said([row({ tripStarts: { patterns: [{ t: "TUNNEY'S PASTURE", n: { 5: 1 } }] } })])).toBe('1 trip from 5–6 AM');
  });
  it('says Irregular where the starts name the last stop differently from the row, or hold too few, or another row goes to the same one', () => {
    expect(said([row({ stopOwnDepartures: { a: { overnight: 2 } }, tripStarts: { patterns: [{ t: 'Pasture Station', n: { 5: 2 } }] } } as Partial<ShapeProperties>)])).toBe('Irregular');
    expect(said([row({ stopOwnDepartures: { a: { overnight: 2 } }, tripStarts: { patterns: [{ t: 'Hurdman', n: { 5: 1 } }] } } as Partial<ShapeProperties>)])).toBe('Irregular');
    expect(said([row({ tripStarts: { patterns: [{ t: "Tunney's Pasture", n: { 5: 1 } }] } })], true)).toBe('Irregular');
  });
  it('counts a trip that runs alone on its pattern', () => {
    expect(said([row({ stopLoneDepartures: { b: [330] } } as Partial<ShapeProperties>)])).toBe('Irregular');
  });
  it('counts its own route only: 107B has none where the 107 runs to the same place (YRT, weekday late)', () => {
    const other = row({ routeId: '107', stopOwnDepartures: { a: { overnight: 5 } } } as Partial<ShapeProperties>);
    expect(ownBusWords(row({ routeId: '10702' }), [row({ routeId: '10702' }), other], stops, false, 'overnight', 'Irregular')).toBeNull();
  });
  it('has no words where no bus leaves: none in the period, one that only arrives, or one going elsewhere', () => {
    expect(said([row({ stopOwnDepartures: { a: { midday: 4 } } } as Partial<ShapeProperties>)])).toBeNull();
    expect(said([row({ stopOwnDepartures: { c: { overnight: 1 } } } as Partial<ShapeProperties>)])).toBeNull();
    expect(said([row({ tripStarts: { patterns: [{ t: 'Hurdman', n: { 5: 1 } }] } })])).toBeNull();
    expect(said([row({ stopOwnDepartures: { a: { overnight: 2 } }, tripStarts: { patterns: [{ t: 'Hurdman', n: { 5: 2 } }] } } as Partial<ShapeProperties>)])).toBeNull();
  });
});
