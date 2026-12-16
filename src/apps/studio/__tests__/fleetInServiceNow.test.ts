import { describe, expect, it } from 'vitest';
import { agencyRouteCount, agencyRoutes } from '../fleetModel';
import type { StudioVehiclesFile } from '../../../../shared/studioVehicles';
import { liveFollowsRoute } from '../../../../shared/livePollingConfig';

const g = { routes: ['501'], modes: [0], scheduled: 20, implied: 21, runningMin: 180, layoverMin: 12, atTarget: { 5: 40, 10: 20, 15: 14 } };

describe('Fleet: in service now (CIV-2056)', () => {
  it('counts only routes Live reads every vehicle of', () => {
    expect(liveFollowsRoute('ttc', '501')).toBe(true);
    expect(liveFollowsRoute('ttc', '7')).toBe(true);
    // CIV-6088: TTC is followed on every route (86 was outside the old hand list); a name no timetable has serves no
    // vehicles from the vehicles answer, which names only timetable routes.
    expect(liveFollowsRoute('ttc', '86')).toBe(true);
    expect(liveFollowsRoute('hamilton', '9999')).toBe(false);
    expect(liveFollowsRoute('kingston', '502')).toBe(true);
    expect(liveFollowsRoute('nowhere', '1')).toBe(false);
  });
  it('the network total counts every route running at the time of day', () => {
    const file = { periods: { midday: [{ ...g, routes: ['501', '504'] }, { ...g, routes: ['505'] }] } } as unknown as StudioVehiclesFile;
    expect(agencyRoutes(file, 'midday')).toEqual(['501', '504', '505']);
    expect(agencyRouteCount(file, 'midday')).toBe(3);
    expect(agencyRoutes(file, 'evening')).toEqual([]);
  });
});
