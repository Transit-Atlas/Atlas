import { describe, expect, it } from 'vitest';
import { GtfsValidationError } from '../preparedFeed';
import { invalidNewerArchiveReason } from '../invalidArchiveRefusal';

const invalid = new GtfsValidationError({ issues: [{ severity: 'error', code: 'E040_stop_lat', message: '1 records in stops.txt are missing required field "stop_lat".' }] } as never);

describe('a newer archived zip that fails validation is refused, not failed (CIV-6415)', () => {
  it('refuses TTC reading its held S1000546 zip while the map is on a2c8d495', () => {
    const reason = invalidNewerArchiveReason(invalid, 'gtfs/archive/ttc/20270102-fc9e16618325c54d.zip', '20261219-a2c8d495bf7b06fe');
    expect(reason).toContain('20270102-fc9e16618325c54d');
    expect(reason).toContain('20261219-a2c8d495bf7b06fe');
  });
  it('still fails when the live zip itself fails validation', () => {
    expect(invalidNewerArchiveReason(invalid, 'gtfs/archive/ttc/20261219-a2c8d495bf7b06fe.zip', '20261219-a2c8d495bf7b06fe')).toBeNull();
  });
  it('still fails for any other error, or with no live zip to keep', () => {
    expect(invalidNewerArchiveReason(new Error('could not read'), 'gtfs/archive/ttc/x.zip', '20261219-a2c8d495bf7b06fe')).toBeNull();
    expect(invalidNewerArchiveReason(invalid, 'gtfs/archive/ttc/x.zip', null)).toBeNull();
  });
});
