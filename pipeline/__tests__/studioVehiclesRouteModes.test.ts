import { describe, expect, it } from 'vitest';
import { buildStudioVehiclesFile } from '../studioVehiclesFile.js';
import { effectiveMode } from '../../shared/modes.js';

// CIV-4421: the Studio vehicles file carries every route's mode by route_id, read from the feed's own routes (the map's mode),
// so the Live recorder can count the vehicles on the road by mode for Fleet's one row per mode.
describe('Studio vehicles file route modes (CIV-4421)', () => {
  it('maps each route_id to the map\'s mode, from the feed\'s routes', () => {
    const routes = [
      { route_id: '1', route_short_name: '1', route_long_name: 'Line 1', route_type: 1 },
      { route_id: '501', route_short_name: '501', route_long_name: 'Queen', route_type: 0 },
      { route_id: '7', route_short_name: '7', route_long_name: 'Bathurst', route_type: 3 },
    ];
    const gtfs = { routes, stops: [], trips: [], stopTimes: [], calendar: [], calendarDates: [] } as never;
    const file = buildStudioVehiclesFile({ gtfs, referenceDate: '20261202', activeServiceIdsByCalendarDay: new Map() }, 'ttc', 'f.zip');
    const mode = (r: typeof routes[number]) => effectiveMode({ routeType: r.route_type, routeShortName: r.route_short_name, routeLongName: r.route_long_name, agencySlug: 'ttc' });
    expect(file.routeModes).toEqual(Object.fromEntries(routes.map(r => [r.route_id, mode(r)])));
    expect(file.routeModes).toMatchObject({ '7': 3, '1': 1 });
  });
});
