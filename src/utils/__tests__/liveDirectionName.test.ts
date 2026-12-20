import { describe, expect, it } from 'vitest';
import { liveDirectionName, liveDirectionNamesFromRows } from '../../../shared/liveGrouping';

// CIV-4002: route_now and stop_now name a direction as the Live map does.
describe('Live direction names', () => {
  it('writes "to" once and joins two streets', () => {
    expect(liveDirectionName('Finch and Morningside')).toBe('to Finch & Morningside');
    expect(liveDirectionName('to Union')).toBe('to Union');
  });

  it('names only the directions whose rows carry the stamped map label', () => {
    const rows = [
      { directionId: 0, mapDirectionLabel: 'Warden' },
      { directionId: 0, mapDirectionLabel: 'Warden' },
      { directionId: 1 },
    ];
    expect(liveDirectionNamesFromRows(rows)).toEqual(new Map([[0, 'to Warden']]));
    expect(liveDirectionNamesFromRows([{ directionId: 1 }])).toEqual(new Map());
  });
});
