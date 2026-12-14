import { describe, expect, it } from 'vitest';
import { GtfsValidationError as FromCore } from '../process-core';
import { GtfsValidationError, stopCoordinates } from '../preparedFeed';
import type { GtfsData } from '../../types/gtfs';

// CIV-5609: processGtfsBuffer's first stages moved to preparedFeed.ts unchanged; process-core still exports the same error class.
describe('preparedFeed (CIV-5609)', () => {
  it('process-core re-exports the one GtfsValidationError, so instanceof checks still match', () => {
    expect(FromCore).toBe(GtfsValidationError);
  });

  it('stopCoordinates keeps stops with a finite position only', () => {
    const gtfs = { stops: [
      { stop_id: 'a', stop_lat: '43.65', stop_lon: '-79.38' },
      { stop_id: 'b', stop_lat: '', stop_lon: '-79.38' },
      { stop_id: 'c', stop_lat: 'x', stop_lon: '1' },
      { stop_id: 'd', stop_lat: '0', stop_lon: '0' },
    ] } as unknown as GtfsData;
    expect([...stopCoordinates(gtfs)]).toEqual([['a', { lat: 43.65, lon: -79.38 }], ['d', { lat: 0, lon: 0 }]]);
    expect(stopCoordinates({} as GtfsData).size).toBe(0);
  });
});
