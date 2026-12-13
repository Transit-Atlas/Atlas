import { describe, expect, it } from 'vitest';
import { liveDirectionName, liveDirectionNamesFromRows } from '../../../shared/liveGrouping';

// CIV-4002: route_now and stop_now name a direction as the Live map does.
describe('Live direction names', () => {
  it('writes "to" once and joins two streets', () => {
    expect(liveDirectionName('Finch and Morningside')).toBe('to Finch & Morningside');
    expect(liveDirectionName('to Union')).toBe('to Union');
  });

  it('names each direction by its longest row, measured end to end as the map measures a shape', () => {
    const stops = new Map([['a', { lat: 0, lon: 0 }], ['b', { lat: 0, lon: 0.01 }], ['c', { lat: 0, lon: 0.05 }]]);
    const rows = [
      { directionId: 0, headsign: 'Short Turn Loop', stopOrder: ['a', 'b'] },
      { directionId: 0, headsign: 'Warden', stopOrder: ['a', 'b', 'c'] },
      { directionId: 1, headsign: 'Kennedy', stopOrder: ['missing', 'also missing'] },
    ];
    expect(liveDirectionNamesFromRows(rows, stops, '102')).toEqual(new Map([[0, 'to Warden'], [1, 'to Kennedy']]));
  });
});
