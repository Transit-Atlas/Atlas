/** CIV-7341 (Atlas-Internal#2321): asked at 60, Seattle's 44, 48, C, D and E were both "every 90 min" and "no regular frequency". */
import { expect, it, vi } from 'vitest';

const fig = (shown: string, waitMinutes: number | null) => ({ hours: '', shown, waitMinutes });
const some = fig('some trips (14), but no regular frequency', null);
const route = (name: string, night: number | null, overnight = some) => ({ key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], night, figures: { late: fig('every 30 min', 30), overnight } });
vi.mock('./toolHelpers', async orig => ({ ...(await orig<typeof import('./toolHelpers')>()), needAgency: async () => ({ slug: 'kingcountymetro', name: 'King County Metro' }), validThrough: () => '2027-04-17' }));
vi.mock('./atlasData', async orig => ({ ...(await orig<typeof import('./atlasData')>()), routeList: async () => [route('36', 60, fig('every 60 min', 60)), route('44', 90), route('7', null)] }));
vi.mock('./tripData', async orig => ({ ...(await orig<typeof import('./tripData')>()), routeTripStarts: async () => null }));
const { nightHandlers } = await import('./nightTools');
const names = (rows: Array<{ route: string }> | undefined) => (rows ?? []).map(r => r.route);

it('a route named at a looser grade is not listed again as having no regular frequency', async () => {
  const r = await nightHandlers.night_service({ agency: 'King County Metro', every: 60 }) as Record<string, any>;
  expect(names(r.routes)).toEqual(['36']);
  expect(names(r.routesAtLooserGrade)).toEqual(['44']);
  expect(names(r.routesWithSomeTripsNoRegularFrequency)).toEqual(['7']);
  expect(r.routesNotMeetingGrade).toBe(2);
});
