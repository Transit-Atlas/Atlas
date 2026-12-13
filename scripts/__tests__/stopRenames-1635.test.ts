import { describe, expect, it } from 'vitest';
import { renamedStopName, renamesById } from '../../shared/stopRenames';
import { renameStops } from '../../pipeline/transforms/stop-renames';
import { loadStopRenames } from '../live/live-agency-config';
import { SPEED_DEFINITIONS } from '../../mcp/speedTools';

// CIV-5276 (Atlas-Internal#1635): route_speed named "Queen St West at Brock Ave -> Queen St East at Sudbury St": Live read
// TTC's feed name for stop 15348, which the map renames by config (CIV-4984).
describe("Live's stop names take the config renames (CIV-5276)", () => {
  it("TTC's config renames 15348 to Queen St West at Sudbury St, and Live loads it", () => {
    const byId = renamesById(loadStopRenames('ttc'));
    expect(renamedStopName('15348', 'Queen St East at Sudbury St', byId)).toBe('Queen St West at Sudbury St');
  });
  it("Live's TTC timetable gives the map's stop id as stop_code (15348 is stop_id 17662 there)", () => {
    const byId = renamesById(loadStopRenames('ttc'));
    expect(renamedStopName(['17662', '15348'], 'Queen St East at Sudbury St', byId)).toBe('Queen St West at Sudbury St');
    expect(renamedStopName(['17662', '15348'], 'Some other name', byId)).toBe('Some other name');
  });
  it('a feed that changed the name, or a stop with no rename, keeps its own name', () => {
    const byId = renamesById([{ stopId: '1', from: 'Old', to: 'New' }]);
    expect(renamedStopName('1', 'Fixed by the agency', byId)).toBe('Fixed by the agency');
    expect(renamedStopName('2', 'Other', byId)).toBe('Other');
    expect(loadStopRenames('no-such-agency')).toEqual([]);
  });
  it("the schedule pipeline's renames read as before", () => {
    const out = renameStops({ stops: [{ stop_id: '1', stop_name: 'Old' }, { stop_id: '2', stop_name: 'Other' }] } as never, [{ stopId: '1', from: 'Old', to: 'New' }, { stopId: '3', from: 'X', to: 'Y' }]);
    expect(out.gtfs.stops!.map(s => s.stop_name)).toEqual(['New', 'Other']);
    expect(out.renamed).toBe(1);
    expect(out.stale.map(s => s.stopId)).toEqual(['3']);
  });
  it('route_speed says the 30-trip minimum is the whole day, and a figure counts its own part of the day', () => {
    expect(SPEED_DEFINITIONS.minimums).toContain('30 trips across the whole day');
    expect(SPEED_DEFINITIONS.trips).toContain('in its own part of the day');
  });
});
