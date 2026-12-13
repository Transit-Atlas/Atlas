// CIV-5438 (Atlas-Internal#1623; accuracy first): GO Lakeshore West (release-mxlfarou ends and trips) read "Westbound" on weekdays and
// "Southbound" on Sundays: Sunday's 4 Niagara Falls trips pulled the unweighted mean end south-east. Ends weighted by trips read
// Westbound both days.
import { describe, expect, it } from 'vitest';
import { labelDirectionGroups } from '../directionLabel';

const UNION: [number, number] = [-79.3803, 43.6445];
const line = (dir: number, end: [number, number], trips: number, start: [number, number] = UNION): GeoJSON.Feature => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: dir === 0 ? [start, end] : [end, UNION] }, properties: { directionId: dir, departuresInDay: trips },
});
const WEST_HARBOUR: [number, number] = [-79.866, 43.271], ALDERSHOT: [number, number] = [-79.855, 43.313];
const CONFEDERATION: [number, number] = [-79.771, 43.229], NIAGARA: [number, number] = [-79.064, 43.109];
const OAKVILLE: [number, number] = [-79.682, 43.455], HAMILTON: [number, number] = [-79.869, 43.253];

describe('direction labels weight branch ends by trips (CIV-5438)', () => {
  it('weekday Lakeshore West reads Westbound / Eastbound', () => {
    const f = [line(0, WEST_HARBOUR, 15), line(0, ALDERSHOT, 18), line(0, OAKVILLE, 4), line(0, HAMILTON, 4), line(0, CONFEDERATION, 3), line(1, WEST_HARBOUR, 45)];
    expect(Object.fromEntries(labelDirectionGroups(f, [0, 1]))).toEqual({ 0: 'Westbound', 1: 'Eastbound' });
  });

  it('Sunday Lakeshore West, with 4 Niagara Falls trips, still reads Westbound / Eastbound', () => {
    const f = [line(0, WEST_HARBOUR, 14), line(0, ALDERSHOT, 16), line(0, CONFEDERATION, 2), line(0, NIAGARA, 4), line(1, WEST_HARBOUR, 36)];
    expect(Object.fromEntries(labelDirectionGroups(f, [0, 1]))).toEqual({ 0: 'Westbound', 1: 'Eastbound' });
  });

  it('with no trip counts, ends weigh the same (as before)', () => {
    const plain = (dir: number, end: [number, number]) => ({ ...line(dir, end, 0), properties: { directionId: dir } });
    const f = [plain(0, WEST_HARBOUR), plain(0, ALDERSHOT), plain(0, CONFEDERATION), plain(0, NIAGARA), plain(1, WEST_HARBOUR)];
    expect(labelDirectionGroups(f, [0, 1]).get(0)).toBe('Southbound');
  });
});
