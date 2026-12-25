/** CIV-7346: trip_time and transfer_waits give the credit of every agency whose trips they give, and of no other. */
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitTimetable, type Timetable } from '../shared/timetable';
import type { AtlasStore } from '../shared/mcpStore';
import * as data from './atlasData';
import { agencyNamesIn, withScheduleWarning } from './toolHelpers';
import { tripHandlers } from './tripTools';

const licence = (name: string) => ({ url: `https://example.org/${name}`, attribution: 'required' as const, name: `Licence ${name}` });
const catalog = ['one', 'two', 'three'].map(slug => ({ slug, name: `Agency ${slug} (Metro)`, region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20991231', center: [43.7, -79.4], dataLicense: licence(slug) }));
const stops = [{ id: 'A1', name: 'Alpha St', lat: 43.71, lon: -79.41, routeIds: ['1'] }, { id: 'B1', name: 'Beta St', lat: 43.72, lon: -79.41, routeIds: ['1'] }];
/** Route 1 from Alpha St to Beta St, three trips; the third agency's only runs back the other way. */
const timetable = (back: boolean) => splitTimetable({
  v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A1', 'B1'], routes: [['1', '1']], headsigns: ['Beta'],
  trips: [480, 510, 540].map(t => [0, 0, 1, back ? [1, t, t, 0, t + 10, t + 10] : [0, t, t, 1, t + 10, t + 10]] as Timetable['trips'][number]),
} as Timetable);
const files = { one: timetable(false), two: timetable(false), three: timetable(true) } as Record<string, ReturnType<typeof timetable>>;

describe('credits for the agencies a trip answer uses (CIV-7346)', () => {
  data.useStore({
    ...memoryStore({ catalog, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: a.slug, parentAgency: null }])), files: {} } as never),
    available: async () => new Set(catalog.map(c => c.slug)), summaries: async () => [], routeFeatures: async () => [], stops: async () => stops, timetableIndex: async (s: string) => files[s].index, timetableShard: async (s: string, n: number) => files[s].shards[n].places,
  } as unknown as AtlasStore);
  const tools = withScheduleWarning(tripHandlers as never) as Record<string, (args: object) => Promise<{ credit?: string }>>;
  for (const tool of ['trip_time', 'combined_frequency']) it(`${tool}: both agencies that run, not the one asked also that runs no trip that way`, async () => {
    const { credit } = await tools[tool]({ agency: 'Agency one', also_agencies: ['Agency two', 'Agency three'], from_stop: 'Alpha St', to_stop: 'Beta St', day: 'Weekday' });
    expect(credit).toContain('Licence one');
    expect(credit).toContain('Licence two');
    expect(credit).not.toContain('Licence three');
  });
  it('transfer_waits: the agency changed to is named under toAgency, and credited', () => {
    expect(agencyNamesIn({ agency: 'MiWay', toAgency: 'TTC', from: '1' })).toEqual(['MiWay', 'TTC']);
  });
});
