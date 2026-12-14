import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { labelDirectionGroups } from '../directionLabel';

// Atlas-Internal#1623 case 5: GO Lakeshore West read "Southbound"/"Northbound" on Sundays (the Niagara Falls trips pull
// direction 0's ends south). GO's own words are Westbound (0, to West Harbour, Aldershot, Niagara Falls) and Eastbound (1, to Union).
describe('GO Lakeshore West directions (#1623)', () => {
  const go = JSON.parse(readFileSync(join(import.meta.dirname, '../../config/agencies/go.json'), 'utf8'));
  it('the agency config names them', () => {
    expect(go.directionLabels.LW).toEqual({ 0: 'Westbound', 1: 'Eastbound' });
  });
  it('the override wins over the shape-made label', () => {
    const line = (dirId: number, coords: number[][]) => ({ type: 'Feature', properties: { directionId: dirId, departuresInDay: 10 }, geometry: { type: 'LineString', coordinates: coords } }) as GeoJSON.Feature;
    const features = [line(0, [[-79.38, 43.645], [-79.06, 43.11]]), line(1, [[-79.06, 43.11], [-79.38, 43.645]])];
    expect([...labelDirectionGroups(features, [0, 1]).values()]).toEqual(['Southbound', 'Northbound']);
    expect(Object.fromEntries(labelDirectionGroups(features, [0, 1], go.directionLabels.LW))).toEqual({ 0: 'Westbound', 1: 'Eastbound' });
  });
});
