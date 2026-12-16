// CIV-6095: the TTC's live feed names no routes, so its hover box read "506" alone: a vehicle takes its route's name from the route's
// own shapes when the feed gives none, and keeps the feed's where it does.
import { expect, it } from 'vitest';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { resolveLiveVehicles } from '../liveResolveVehicles';

const fc = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { routeShortName: '506', routeLongName: 'Carlton', directionId: 0 } }] } as unknown as GeoJSON.FeatureCollection;
const v = (over: Partial<LiveVehicle>) => ({ id: 'a', routeShortName: '506', displayName: '', agencySlug: 'ttc', lat: 0, lon: 0, directionId: 0, headsign: 'Spadina', ...over }) as LiveVehicle;

it("fills in the route's name only where the feed has none", () => {
  const names = (vs: LiveVehicle[]) => resolveLiveVehicles(vs, fc).map(x => x.displayName);
  expect(names([v({}), v({ id: 'b', displayName: 'Feed Name' }), v({ id: 'c', routeShortName: '999' })])).toEqual(['Carlton', 'Feed Name', '']);
});
