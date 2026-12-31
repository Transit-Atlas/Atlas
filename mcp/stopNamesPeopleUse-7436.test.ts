/**
 * CIV-7436: stop names people use that differ from the timetable's by a word found nothing or other places ("Harvard Square"
 * offered Ball Square and Union Square). Names as the agencies write them, July to December 2026 files.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { cityAndStop, commonStopNames } from './atlasData/commonStopNames';
import { stopsNamed } from './atlasData/stopsNear';
import { placeParts } from '../shared/stopNameText';
import { memoryStore } from '../shared/mcpMemoryStore';
import { handlers } from './tools';

type Row = [name: string, lat: number, lon: number];
const AGENCIES: Array<{ slug: string; name: string; region: string; cities: string[]; center: [number, number]; stops: Row[] }> = [
  { slug: 'mbta', name: 'Massachusetts Bay Transportation Authority', region: 'Massachusetts', cities: ['Boston, Massachusetts'], center: [42.36, -71.06], stops: [
    ['Harvard', 42.3734, -71.1189], ['Harvard Ave @ Commonwealth Ave', 42.3503, -71.1312], ['Ball Square', 42.3998, -71.1109], ['Union Square', 42.3772, -71.0947], ['South Station', 42.3523, -71.0553], ['Central', 42.3654, -71.1037], ['Central Square', 42.4656, -70.9461]] },
  { slug: 'octranspo', name: 'OC Transpo', region: 'Ontario', cities: ['Ottawa, Ontario'], center: [45.42, -75.69], stops: [
    ['RIDEAU', 45.4265, -75.6922], ['RIDEAU A', 45.4262, -75.6908], ['RIDEAU / KING EDWARD', 45.4295, -75.6853], ['RIVER / RIDEAU', 45.4332, -75.6705], ['BARRHAVEN CENTRE', 45.2703, -75.7431]] },
  { slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', cities: ['Toronto, Ontario'], center: [43.65, -79.38], stops: [
    ['Queen St East at Neville Park Blvd', 43.6741, -79.2811], ['Neville Park Blvd at Queen St East', 43.6742, -79.2813], ['Jane St at Park Lawn Loop', 43.63, -79.48], ['Union Station', 43.6453, -79.3806], ['1 Front St West-Union Station', 43.6458, -79.3786],
    ['Bloor-Yonge Station - Eastbound Platform', 43.6706, -79.3858], ['Queen St West at Spadina Ave', 43.6487, -79.3966], ['Finch Station', 43.7815, -79.4157], ['Main Street Station', 43.6891, -79.3016], ['Dundas West Station', 43.6569, -79.4527], ['Long Branch Loop', 43.5919, -79.5447], ['St Clair Ave West at Bathurst St', 43.6841, -79.4185]] },
  { slug: 'winnipeg', name: 'Winnipeg Transit', region: 'Manitoba', cities: ['Winnipeg, Manitoba'], center: [49.89, -97.14], stops: [
    ['Northbound Main at Portage and Main Junction', 49.8955, -97.1385], ['Eastbound Portage at Portage and Main Junction', 49.8953, -97.1392], ['Southbound Main at St. Mary', 49.8918, -97.1372], ['Westbound Portage at Vaughan', 49.8926, -97.1481]] },
  { slug: 'advance-transit', name: 'Advance Transit', region: 'New Hampshire', cities: ['Lebanon, New Hampshire'], center: [43.67, -72.28], stops: [
    ['DHMC', 43.6757, -72.2727], ['DHMC East', 43.6752, -72.2719], ['Reed/Dartmouth Hall', 43.7036, -72.2875], ['Aquatic Center', 43.6443, -72.2525]] },
  { slug: 'kingcountymetro', name: 'King County Metro', region: 'Washington', cities: ['Seattle, Washington'], center: [47.61, -122.33], stops: [
    ['Pike St & 4th Ave', 47.6103, -122.3367], ['Pike St & 7th Ave', 47.6118, -122.3331], ['3rd Ave & Pine St', 47.6109, -122.3384]] },
  { slug: 'stm', name: 'Société de transport de Montréal', region: 'Quebec', cities: ['Montréal, Quebec'], center: [45.5, -73.57], stops: [
    ['Station Berri-UQAM', 45.5153, -73.5613], ['Station Lionel-Groulx', 45.4826, -73.5797], ['Station Crémazie Sud (St-Denis / Crémazie)', 45.5463, -73.6386]] },
  { slug: 'omnitrans', name: 'Omnitrans', region: 'California', cities: ['Ontario, California'], center: [34.06, -117.65], stops: [['Main St & Euclid Ave', 34.06, -117.65]] },
  { slug: 'septa', name: 'SEPTA', region: 'Pennsylvania', cities: ['Philadelphia, Pennsylvania'], center: [39.95, -75.16], stops: [['30th Street Station', 39.9549, -75.1832], ['City Hall', 39.9524, -75.1636], ['Market St & 8th St', 39.9512, -75.1536]] },
];
const slugOf = (a: string) => AGENCIES.find(x => x.slug === a)!;
const placed = (slug: string) => slugOf(slug).stops.map(([name, lat, lon]) => ({ name, lat, lon }));
data.useStore(memoryStore({
  catalog: AGENCIES.map(({ stops: _, ...a }) => a),
  files: Object.fromEntries(AGENCIES.map(a => [a.slug, a.stops.map(([stopName, lat, lon], i) => ({ geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { stopId: `${a.slug}${i}`, stopName, routeIds: [] } }))])),
} as never));
const match = async (slug: string, place: string) => {
  const m = await data.matchStopPlace((await data.availableAgencies()).find(a => a.slug === slug)!, place);
  return m.matched ?? m.choices;
};

describe('a name that differs from the timetable\'s by a word (CIV-7436)', () => {
  it.each([
    ['mbta', 'Harvard Square', 'Harvard'],
    ['octranspo', 'Rideau Centre', 'RIDEAU'],
    ['advance-transit', 'Dartmouth Hitchcock Medical Center', 'DHMC'],
  ])('%s "%s" is %s', async (slug, place, want) => expect(await match(slug, place)).toBe(want));

  it('a corner typed with its kinds of street finds the names that leave them out, and asks which', async () => {
    expect(await match('winnipeg', 'Portage Ave at Main St')).toEqual(['Northbound Main at Portage and Main Junction', 'Eastbound Portage at Portage and Main Junction']);
  });
  it('a corner of numbered streets keeps which is the avenue and which the street (Calgary)', () => {
    const stops = [{ name: 'EB 5 AV SW @ 4 ST SW', lat: 51.0485, lon: -114.0718 }];
    expect(commonStopNames(stops, '4 Ave & 5 St')).toEqual([]);
  });
  it('a corner typed with one kind of street is never another kind', () => {
    const at = (name: string) => [{ name, lat: 43.6, lon: -79.4 }];
    expect(commonStopNames(at('King Rd at Main'), 'King Ave at Main St')).toEqual([]);
    for (const name of ['King Avenue at Main', 'King at Main', 'Main / King Av']) expect(commonStopNames(at(name), 'King Ave at Main St'), name).toHaveLength(1);
  });
  it('a name several stops hold still lists them to choose from (Queen)', async () => {
    expect(await match('ttc', 'Queen')).toEqual(expect.arrayContaining(['Queen St East at Neville Park Blvd', 'Queen St West at Spadina Ave']));
  });
  it('a loop finds the stops at it, though none is called a loop', async () => {
    expect(await match('ttc', 'Neville Park Loop')).toEqual(['Queen St East at Neville Park Blvd', 'Neville Park Blvd at Queen St East']);
  });
  it('a place that is no stop\'s name, or a district, still matches none', async () => {
    for (const place of ['Pike Place', 'Pike Place Market', 'the Loop', 'downtown']) expect(await match('kingcountymetro', place), place).toEqual([]);
    expect(await match('ttc', 'Zzz Imaginary Centre')).toEqual([]);
  });
  it('a station word that more than one place shares is not guessed', () => {
    expect(commonStopNames([{ name: 'Harvard', lat: 42.37, lon: -71.12 }, { name: 'Harvard', lat: 42.5, lon: -71.12 }], 'Harvard Square')).toEqual([]);
  });
});

const storeOf = (list: typeof AGENCIES) => memoryStore({ catalog: list.map(({ stops: _, ...a }) => a), files: Object.fromEntries(list.map(a => [a.slug, a.stops.map(([stopName, lat, lon], i) => ({ geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { stopId: `${a.slug}${i}`, stopName, routeIds: [] } }))])) } as never);
describe('a stop typed with its city, in list_agencies near', () => {
  const near = (place: string) => handlers.list_agencies({ near: place, km: 10 }) as Promise<{ near: string; centredOn: string; note?: string; agencies: string[] }>;
  it.each(['Union Station, Toronto', 'Union Station Toronto', 'union station, Toronto, Ontario'])('"%s" measures from the station, by its own name', async place => {
    const res = await near(place);
    expect(res.centredOn).toBe('the stop Union Station (Toronto Transit Commission)');
    expect(res.note).toBe("Atlas doesn't record which city a stop is in, so check that this is the one you meant.");
    expect(res.agencies.map(a => a.split(' | ')[0])).toEqual(['Toronto Transit Commission']);
    expect(res.note ?? '').not.toContain('no stop named');
  });
  it.each([['Harvard Square, Boston', 'the stop Harvard (Massachusetts Bay Transportation Authority)'], ['Rideau Centre, Ottawa', 'the stop RIDEAU (OC Transpo)']])('a name people use works with its city too: %s', async (place, want) => {
    expect((await near(place)).centredOn).toBe(want);
  });
  it.each([['Hughson, Toronto', 'ttc', 'King St. E. @ Hughson St. N.', 43.2557, -79.8676], ['Downtown, Seattle', 'kingcountymetro', 'Downtown Redmond', 47.6717, -122.1186]] as const)('a stop outside the city typed is never said to be in it: %s', async (place, slug, stop, lat, lon) => {
    const agency = { ...AGENCIES.find(a => a.slug === slug)!, stops: [[stop, lat, lon]] as Row[] };
    data.useStore(storeOf([agency]));
    try {
      const res = await near(place);
      expect(res.centredOn).toBe(`the stop ${stop} (${agency.name})`);
      expect(res.note).toContain("Atlas doesn't record which city a stop is in");
      expect(res.near).toBe(place);
    } finally { data.useStore(storeOf(AGENCIES)); }
  });
  it('an agency of that city by the name comes before several stops that hold the word (Metro, Seattle)', async () => {
    const metro = { ...AGENCIES.find(a => a.slug === 'kingcountymetro')!, stops: [['Metro Hall', 47.61, -122.33], ['Metro Base', 47.7, -122.33]] as Row[] };
    data.useStore(storeOf([metro]));
    try {
      expect((await near('Metro, Seattle')).centredOn).toBe("the centre of King County Metro's area");
      expect(await data.namesStopInCity('Metro, Seattle', ['kingcountymetro'])).toBe(false);
    } finally { data.useStore(storeOf(AGENCIES)); }
  });
  it('a place that is no stop there measures from the city, and says so', async () => {
    const res = await near('Pike Place, Seattle');
    expect(res.centredOn).toBe('the city of Seattle, Washington');
    expect(res.note).toContain('Atlas found no stop named "Pike Place" in Seattle, Washington, so these distances are from the city: say so.');
  });
  it('several places of that name in the city are listed and none is picked, whichever agency has them', async () => {
    const own = AGENCIES.find(a => a.slug === 'ttc')!, two = [{ ...own, stops: [['Main Street', 43.6891, -79.3016]] as Row[] }, { ...own, slug: 'go', name: 'GO Transit', stops: [['Main Street', 43.75, -79.5]] as Row[] },
      { ...own, slug: 'mst', name: 'Monterey-Salinas Transit (MST)', region: 'California', cities: ['Monterey, California'], center: [36.6, -121.89] as [number, number], stops: [] as Row[] }];
    data.useStore(storeOf(two));
    try {
      const res = await near('Main Street, Toronto');
      expect(res.centredOn).toBe('the city of Toronto, Ontario');
      expect(res.note).toContain('several places named "Main Street" at the agencies serving Toronto, Ontario (Main Street (Toronto Transit Commission); Main Street (GO Transit)), so these distances are from the city: say so and ask which is meant.');
      expect(await data.stopInCity('Main Street, Toronto')).toBeNull();
      expect((await handlers.list_agencies({ query: 'Main Street, Toronto', km: 10 }) as { note?: string }).note).toContain('several places named "Main Street"');
    } finally { data.useStore(storeOf(AGENCIES)); }
  });
  it('a stop named just that comes before another agency\'s that only holds the words (Harvard, Boston)', async () => {
    const mbta = AGENCIES.find(a => a.slug === 'mbta')!, list = [mbta, { ...mbta, slug: 'bat', name: 'Brockton Area Transit', stops: [['Warren Ave and Harvard St', 42.08, -71.02]] as Row[] }];
    data.useStore(storeOf(list));
    try { expect((await near('Harvard, Boston')).centredOn).toBe('the stop Harvard (Massachusetts Bay Transportation Authority)'); } finally { data.useStore(storeOf(AGENCIES)); }
  });
  it('a town Atlas doesn\'t know, typed with its province, is not read as a city of that name elsewhere', async () => {
    for (const place of ['Zzztown, Ontario', 'Zzztown Ontario', 'Zzztown, Washington', 'Main, Ontario', 'Main, Ontario, CA']) expect(JSON.stringify(await near(place).catch((e: Error) => e.message)), place).not.toMatch(/the city of|California|District of Columbia/);
  });
  it('with no comma, a city is read only where the stop is found in it', async () => {
    for (const place of ['Times Square New York', 'Bay and Wellesley', 'Bank of Montreal', 'Pike Place Seattle']) expect(JSON.stringify(await near(place).catch((e: Error) => e.message)), place).not.toContain('the city of');
  });
  it('a corner or a name is never cut at the word that joins it', () => {
    for (const place of ['Main and Lebanon', 'Main & Lebanon', 'Main at Lebanon', 'Bank of Montreal']) expect(cityAndStop(place), place).toBeNull();
    expect(cityAndStop('Union Station Toronto')).toMatchObject({ stop: 'Union Station', split: true });
  });
  it('a city alone reads as before', async () => expect((await near('Toronto')).centredOn).toBe('the city of Toronto, Ontario'));
});

// Names that already worked: each is settled before the new reading, so none may change.
describe('20 names that already work stay the same', () => {
  it.each([
    ['mbta', 'Harvard'], ['mbta', 'South Station'], ['mbta', 'Union Square'], ['mbta', 'Ball Square'], ['mbta', 'Central Square'],
    ['octranspo', 'Rideau'], ['octranspo', 'Barrhaven Centre'], ['octranspo', 'Rideau / King Edward'],
    ['ttc', 'Union Station'], ['ttc', 'Bloor-Yonge'], ['ttc', 'Queen and Spadina'], ['ttc', 'Finch Station'], ['ttc', 'Main Street Station'], ['ttc', 'Long Branch Loop'], ['ttc', 'St Clair and Bathurst'],
    ['winnipeg', 'Portage at Main'], ['advance-transit', 'DHMC'], ['stm', 'Berri-UQAM'], ['stm', 'Lionel-Groulx'], ['septa', '30th Street'],
  ])('%s "%s" is found by its own name', (slug, place) => {
    const strict = stopsNamed(placed(slug), placeParts(place));
    expect(strict.length).toBeGreaterThan(0);
  });
});
