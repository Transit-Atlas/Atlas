import { describe, expect, it } from 'vitest';
import { isKnownStation, lineLeavesFromTwoPlatforms, sameStationStopIds, stationNameOf, stopCardSiblings, type StationStop } from '../stopStation';
import { openStop } from '../stopCard';
import { SAME_NAME_STATION_LINK_M } from '../rules/limits';

/** A stop as a test writes it: with no place given, all are at one spot. */
type Stop = Omit<StationStop, 'lat' | 'lon'> & { lat?: number; lon?: number };
const at = <T extends Stop>(stop: T) => ({ ...stop, lat: stop.lat ?? 43.6, lon: stop.lon ?? -79.5 });
const same = (clicked: Stop, siblings: readonly Stop[]) => [...sameStationStopIds(at(clicked), siblings.map(at))].sort();

describe('stationNameOf (CIV-1305)', () => {
  it('reads the station a stop name starts with', () => {
    expect(stationNameOf('Kipling Terminal Platform 3')).toBe('kipling terminal');
    expect(stationNameOf('U District Station Bay 2')).toBe('u district station');
    expect(stationNameOf('Salesforce Transit Center Bay 6')).toBe('salesforce transit center');
    expect(stationNameOf('BERNARD TERMINAL PLATFORM 4')).toBe('bernard terminal');
    expect(stationNameOf('Ajax GO Bus')).toBe('ajax go');
    expect(stationNameOf('Bingham Loop')).toBe('bingham loop');
  });

  it('gives no station for a street stop, even one named after a nearby station', () => {
    expect(stationNameOf('Kingston Rd at Pine Ridge Dr')).toBeNull();
    expect(stationNameOf('Bay St at Bloor St West - Bay Station')).toBeNull();
    expect(stationNameOf('Kingston Rd at Celeste Dr East Side - Guildwood GO Station')).toBeNull();
    expect(stationNameOf('Eglinton Ave East at Kennedy Station')).toBeNull();
    expect(stationNameOf('BUR OAK AV / MOUNT JOY GO STATION')).toBeNull();
    expect(stationNameOf('Bayly Eastbound @ Pickering Station')).toBeNull();
    expect(stationNameOf('Station Rd')).toBeNull();
  });

  it('gives no station where the station word names a road, or the stop is near, opposite or off a station', () => {
    // MiWay 3039 and 3046 are street stops on Erindale Station Rd, 52 m apart, one each way.
    expect(stationNameOf('Erindale Station Rd South Of Burnhamthorpe Rd')).toBeNull();
    expect(stationNameOf('Erindale Station Rd North Of Central Pky')).toBeNull();
    expect(stationNameOf('Central Pky West Of Erindale Station Rd')).toBeNull();
    expect(stationNameOf('Main St Near Union Station')).toBeNull();
    expect(stationNameOf('Dundas St Opp Kipling Station')).toBeNull();
    expect(stationNameOf('Kennedy Station - Platform A')).toBe('kennedy station');
  });
});

describe('sameStationStopIds (CIV-1305)', () => {
  it('a street stop keeps only itself: the stop across the road is not its station (TTC 4220, #1092)', () => {
    expect(same({ stopId: '4220', stopName: 'Kingston Rd at Pine Ridge Dr' }, [
      { stopId: '4253', stopName: 'Kingston Rd at Pine Ridge Dr' },
      { stopId: '4241', stopName: 'Kingston Rd at Pine Ridge Dr North Side' },
    ])).toEqual(['4220']);
  });

  it("keeps a terminal's platforms together by name where the feed has no parent stations", () => {
    expect(same({ stopId: '9056', stopName: 'Kipling Terminal Platform 3' }, [
      { stopId: '9099', stopName: 'Kipling Terminal Platform 12' },
      { stopId: '1', stopName: 'Dundas St West at Kipling Ave' },
    ])).toEqual(['9056', '9099']);
  });

  it('keeps platforms with different names together by their parent station (OC Transpo MACKENZIE KING A/B)', () => {
    // The real feed: parent 3000_stn is named just "MACKENZIE KING"; its platforms are 9449 (A) and 3585 (B).
    const parent = { parentStation: '3000_stn', parentStationName: 'MACKENZIE KING' };
    expect(same({ stopId: '9449', stopName: 'MACKENZIE KING A', ...parent }, [
      { stopId: '3585', stopName: 'MACKENZIE KING B', ...parent },
      { stopId: '9', stopName: 'RIDEAU / SUSSEX' },
    ])).toEqual(['3585', '9449']);
    // Before the rebuild publishes parents, the two platforms split: no station word to match by name.
    expect(same({ stopId: '9449', stopName: 'MACKENZIE KING A' }, [{ stopId: '3585', stopName: 'MACKENZIE KING B' }])).toEqual(['9449']);
  });

  it('reads parent names the way the feeds write them: STM in capitals with the station word first, TTC short with none', () => {
    // STM: "STATION ANGRIGNON", any case, station word anywhere.
    const stm = { parentStation: 'ANG', parentStationName: 'STATION ANGRIGNON' };
    expect(same({ stopId: '1', stopName: 'Angrignon', ...stm }, [{ stopId: '2', stopName: 'Angrignon - Terminus', ...stm }])).toEqual(['1', '2']);
    // A street-corner child still counts when its parent names a station.
    expect(same({ stopId: '3', stopName: 'Lamont / Bannantyne', ...stm }, [{ stopId: '4', stopName: 'Angrignon', ...stm }])).toEqual(['3', '4']);
    // TTC: parent "Union", no station word. Its platforms aren't street corners, so the parent counts.
    const ttc = { parentStation: '15772', parentStationName: 'Union' };
    expect(same({ stopId: '13815', stopName: 'Union Station - Northbound Platform', ...ttc }, [
      { stopId: '13816', stopName: 'Union Station - Southbound Platform', ...ttc },
      { stopId: '10935', stopName: 'Union Station - Streetcar Platform', ...ttc },
    ])).toEqual(['10935', '13815', '13816']);
  });

  it("ignores a parent that isn't a station (MiWay's street-corner place_ parents)", () => {
    const corner = { parentStation: 'place_cormav', parentStationName: 'Mavis Rd At Courtneypark Dr' };
    expect(same({ stopId: '1', stopName: 'Mavis Rd At Courtneypark Dr', ...corner }, [
      { stopId: '2', stopName: 'Mavis Rd At Sombrero Way', ...corner },
    ])).toEqual(['1']);
  });

  it('a street stop named after a station splits from the station itself (TTC Bay)', () => {
    expect(same({ stopId: '1', stopName: 'Bay Station - Eastbound Platform' }, [
      { stopId: '2', stopName: 'Bay St at Bloor St West - Bay Station' },
      { stopId: '3', stopName: 'Bay Station - Westbound Platform' },
    ])).toEqual(['1', '3']);
  });
});

describe('a station whose name looks like a street corner (CIV-7668)', () => {
  const dublin = { stopName: 'Dublin / Pleasanton', parentStation: 'DUBL', parentStationName: 'Dublin / Pleasanton' };

  it("reads its platforms together where a train stops at the agency's own station (BART Dublin / Pleasanton)", () => {
    const west = { stopId: 'L20-1', stopName: 'West Dublin / Pleasanton', parentStation: 'WDUB', parentStationName: 'West Dublin / Pleasanton', knownStation: true };
    expect(same({ stopId: 'L30-1', ...dublin, knownStation: true }, [{ stopId: 'L30-2', ...dublin, knownStation: true }, west])).toEqual(['L30-1', 'L30-2']);
    // Not known as a station, it reads as a street corner, and stays apart.
    expect(same({ stopId: 'L30-1', ...dublin }, [{ stopId: 'L30-2', ...dublin }])).toEqual(['L30-1']);
  });

  const route = (routeId: string, routeType: number, agencySlug = 'x') => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { routeId, routeType, agencySlug } });
  const stop = (stopId: string, parentStation: string | undefined, routeIds: string[], names: { stopName?: string; parentStationName?: string } = {}, agencySlug = 'x') =>
    ({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { stopId, parentStation, routeIds, agencySlug, ...names } });
  const known = (features: unknown[]) => [...new Set((features as GeoJSON.Feature[]).flatMap(f => f.properties?.parentStation ?? []))].filter(p => isKnownStation(features as GeoJSON.Feature[], 'x', p)).sort();

  it('knows a station by a train at any of its stops: subway, light rail or streetcar, not a bus', () => {
    expect(known([route('T', 1), route('S', 0), route('B', 3), route('T', 1, 'y'),
      stop('1', 'subway', ['T']), stop('2', 'subway', ['B']), stop('3', 'tram', ['S', 'B']), stop('4', 'corner', ['B']), stop('5', undefined, ['T']), stop('6', 'other', ['T'], {}, 'y')])).toEqual(['subway', 'tram']);
  });

  it("knows a park-and-ride by its station's name, however it is spelled", () => {
    const at = (parentStationName: string) => known([stop('1', 'p', ['B'], { stopName: 'A St & B St', parentStationName }), stop('2', 'p', ['B'], { stopName: 'A St & B St', parentStationName })]);
    for (const name of ['Cathcart Park & Ride', 'Ash Way Park and Ride', 'Eastgate Park-n-Ride', 'Sterling P&R', '24th St/Baseline PNR', 'Broadway & Dartmouth PnR']) expect(at(name), name).toEqual(['p']);
    for (const name of ['Park Ave & Ride Rd', 'Parkside / Ridge Rd', 'Mavis Rd At Courtneypark Dr']) expect(at(name), name).toEqual([]);
  });

  it("knows one by its stops' names only where every stop says so (RTD Denver 8th / Coffman, not Alameda / Havana)", () => {
    expect(known([
      stop('1', 'coffman', ['B'], { stopName: '8th & Coffman PnR Gate C', parentStationName: '8th / Coffman' }), stop('2', 'coffman', ['B'], { stopName: '8th & Coffman PnR Gate F', parentStationName: '8th / Coffman' }),
      stop('3', 'havana', ['B'], { stopName: 'S Havana St & Alameda Ave', parentStationName: 'Alameda / Havana' }), stop('4', 'havana', ['B'], { stopName: 'Alameda & Havana PnR', parentStationName: 'Alameda / Havana' }),
    ])).toEqual(['coffman']);
  });

  it('stays apart where a line leaves from two platforms to the same place in the same part of a day (Valley Metro A at Gilbert Rd/Main St)', () => {
    const row = (day: string, stopOwnDepartures: object | undefined, more: object = {}) =>
      ({ ...route('A', 0), properties: { ...route('A', 0).properties, day, directionId: 1, headsign: 'Downtown', stopHeadways: { 1: 20, 2: 20 }, stopOwnDepartures, ...more } });
    const two = (...rows: unknown[]) => lineLeavesFromTwoPlatforms([...rows, stop('1', 'gilbert', ['A']), stop('2', 'gilbert', ['A'])] as GeoJSON.Feature[], 'x', 'gilbert');
    expect(two(row('Weekday', { 1: { midday: 3 } }), row('Sunday', { 1: { evening: 6 }, 2: { evening: 6 } }))).toBe(true);
    // Two rows of one line, one platform each.
    expect(two(row('Weekday', { 1: { midday: 3 } }), row('Weekday', { 2: { midday: 3 } }))).toBe(true);
    // Another part of the day (WMATA Blue at Rosslyn), another destination, or a platform trains only arrive at.
    expect(two(row('Weekday', { 1: { midday: 3 }, 2: { evening: 3, midday: 0 } }))).toBe(false);
    expect(two(row('Weekday', { 1: { midday: 3 } }), row('Weekday', { 2: { midday: 3 } }, { headsign: 'Uptown', directionId: 0 }))).toBe(false);
    expect(two(row('Weekday', { 1: { midday: 3 }, 2: { midday: 3 } }, { arriveOnlyStops: ['2'] }))).toBe(false);
    // A trip that runs alone counts, and with no counts nothing shows it leaves from only one.
    expect(two(row('Weekday', { 1: { midday: 3 } }, { stopLoneDepartures: { 2: [11 * 60] } }))).toBe(true);
    expect(two(row('Weekday', undefined))).toBe(true);
  });
});

describe('the decision-page stops and stations (CIV-1305)', () => {
  const ids = same;

  it('street pairs split: DRT Kingston WB @ Chapman, TTC Davisville at Cleveland, TriMet A Ave & Chandler, MiWay Erindale Station Rd', () => {
    expect(ids({ stopId: '1596', stopName: 'Kingston Westbound @ Chapman' }, [{ stopId: '2238', stopName: 'Kingston Eastbound @ Ritchie' }])).toEqual(['1596']);
    // Same name on both sides of the road: still two stops.
    expect(ids({ stopId: '1871', stopName: 'Davisville Ave at Cleveland St' }, [{ stopId: '1872', stopName: 'Davisville Ave at Cleveland St' }])).toEqual(['1871']);
    expect(ids({ stopId: '2', stopName: 'A Ave & Chandler' }, [{ stopId: '4', stopName: 'A Ave & 10th St' }])).toEqual(['2']);
    expect(ids({ stopId: '3039', stopName: 'Erindale Station Rd South Of Burnhamthorpe Rd' }, [{ stopId: '3046', stopName: 'Erindale Station Rd North Of Central Pky' }])).toEqual(['3039']);
  });

  it('TTC Kennedy stays one station: bus platforms, the subway platform and the drop-off platform', () => {
    expect(ids({ stopId: '14708', stopName: 'Kennedy Station - Platform A' }, [
      { stopId: '14709', stopName: 'Kennedy Station - Platform A' },
      { stopId: '14947', stopName: 'Kennedy Station - Subway Platform' },
      { stopId: '16453', stopName: 'Kennedy Station Drop-off Platform' },
      { stopId: '16392', stopName: 'Kennedy Station - Platform B' },
      { stopId: '3539', stopName: 'Eglinton Ave East at Kennedy Station' },
    ])).toEqual(['14708', '14709', '14947', '16392', '16453']);
  });
});

describe('stopCardSiblings (CIV-1305)', () => {
  const hubIds = { ttc: new Set(['14708', '14947', '3539']), go: new Set(['KE']) };
  const hubRoutes = { ttc: new Set(['2', '43', '54']), go: new Set(['ST']) };
  const own = [
    { stopId: '14708', stopName: 'Kennedy Station - Platform A', routeIds: ['43'] },
    { stopId: '14947', stopName: 'Kennedy Station - Subway Platform', routeIds: ['2'] },
    { stopId: '3539', stopName: 'Eglinton Ave East at Kennedy Station', routeIds: ['54'] },
  ].map(at);

  it("narrows only the clicked agency to its station; another agency at the station keeps the hub's stops (GO at Kennedy)", () => {
    const card = stopCardSiblings('ttc', own[0], own, hubIds, hubRoutes);
    expect([...card.siblingIdsByAgency.ttc].sort()).toEqual(['14708', '14947']);
    expect([...card.routesByAgency.ttc].sort()).toEqual(['2', '43']);
    expect(card.siblingIdsByAgency.go).toBe(hubIds.go);
    expect(card.routesByAgency.go).toBe(hubRoutes.go);
  });

  it("a street stop keeps only its own routes, even when the hub didn't list the clicked stop itself", () => {
    const clicked = at({ stopId: '4220', stopName: 'Kingston Rd at Pine Ridge Dr', routeIds: ['102', '12'] });
    const card = stopCardSiblings('ttc', clicked, [at({ stopId: '4253', stopName: 'Kingston Rd at Pine Ridge Dr', routeIds: ['102', '86'] })],
      { ttc: new Set(['4253']) }, { ttc: new Set(['102', '12', '86']) });
    expect([...card.siblingIdsByAgency.ttc]).toEqual(['4220']);
    expect([...card.routesByAgency.ttc].sort()).toEqual(['102', '12']);
  });
});

describe('two stations with one name (CIV-7849)', () => {
  const named = (stopName: string, places: Record<string, [number, number]>, parents: Record<string, string> = {}) =>
    Object.entries(places).map(([stopId, [lat, lon]]) => ({ stopId, stopName, lat, lon, parentStation: parents[stopId], parentStationName: parents[stopId] && stopName }));
  const from = (stops: readonly StationStop[], id: string) => same(stops.find(s => s.stopId === id)!, stops);
  // Places from the agencies' own files.
  const oakton = named('Oakton Station', { '220n0115': [42.02432, -87.89432], '220s0477': [42.02363, -87.89454], '270n0160': [42.02515, -87.81315], '270s0250': [42.02463, -87.8128] });

  it("splits places miles apart: Pace's Oakton Station, Nashville's Thompson Station, Community Transit's 4th Ave W SB", () => {
    expect(from(oakton, '220s0477')).toEqual(['220n0115', '220s0477']);
    expect(from(oakton, '270s0250')).toEqual(['270n0160', '270s0250']);
    expect(from(named('THOMPSON STATION INBOUND', { NXITHMPN: [36.11204, -86.74567], MXITHOMP: [36.12717, -86.71144] }), 'NXITHMPN')).toEqual(['NXITHMPN']);
    expect(from(named('4th Ave W SB Station', { 2788: [47.90997, -122.23946], 3042: [47.8818, -122.23918] }), '2788')).toEqual(['2788']);
  });

  it('keeps a real station whole: 34 St-Penn, North Station, Orillia, and Oceanside, whose ends are 642 m apart with a stop between', () => {
    const penn = named('34 St-Penn Station', { 128: [40.75037, -73.99106], A28: [40.75229, -73.99339] });
    expect(from(penn, '128')).toEqual(['128', 'A28']);
    const north = named('North Station', { 9070027: [42.36546, -71.05824], 'place-north': [42.36558, -71.06129], 'BNT-0000': [42.36642, -71.06233] }, { 'BNT-0000': 'place-north' });
    for (const s of north) expect(from(north, s.stopId), s.stopId).toEqual(['9070027', 'BNT-0000', 'place-north']);
    const oceanside = named('Oceanside Transit Center', { 27000: [33.19088, -117.37835], 28100: [33.18856, -117.37649], octc: [33.19367, -117.37971] });
    for (const s of oceanside) expect(from(oceanside, s.stopId), s.stopId).toEqual(['27000', '28100', 'octc']);
    // Route 8's bay is drawn at the hospital, 549 m from the nearest other one, though its buses leave from the terminal (CIV-8140).
    const orillia = named('Downtown Terminal', { NRT: [44.60854, -79.4198], LRT: [44.60838, -79.41984], SRT: [44.60851, -79.41997], GRT: [44.608, -79.4204], WROBR: [44.60811, -79.42009], WRCR: [44.6054, -79.4263] });
    for (const s of orillia) expect(from(orillia, s.stopId), s.stopId).toEqual(['GRT', 'LRT', 'NRT', 'SRT', 'WRCR', 'WROBR']);
    // Without the stop between them, Oceanside's ends are too far apart.
    expect(from(oceanside.filter(s => s.stopId !== '27000'), 'octc')).toEqual(['octc']);
  });

  it("keeps stops the agency itself puts in one station together at any distance, the station's own record too", () => {
    const far = named('Long Station', { A: [43.6, -79.5], B: [43.61, -79.5], P: [43.62, -79.5] }, { A: 'P', B: 'P' });
    for (const s of far) expect(from(far, s.stopId), s.stopId).toEqual(['A', 'B', 'P']);
  });

  it("goes on from a platform the agency puts in the station to a stop of its name beside that one", () => {
    const stops = named('Long Station', { A: [43.6, -79.5], B: [43.61, -79.5], bay: [43.612, -79.5] }, { A: 'P', B: 'P' });
    expect(from(stops, 'A')).toEqual(['A', 'B', 'bay']);
  });

  it('splits just past the limit, not just inside it', () => {
    const apart = (metres: number) => from(named('Long Station', { A: [43.6, -79.5], B: [43.6 + metres / 111_195, -79.5] }), 'A');
    expect(apart(SAME_NAME_STATION_LINK_M - 5)).toEqual(['A', 'B']);
    expect(apart(SAME_NAME_STATION_LINK_M + 5)).toEqual(['A']);
  });

  it("gives the opened card only its own place's stops and routes, while the map's list stays as it was", () => {
    const routes: Record<string, string[]> = { '220n0115': ['226', '101', '250'], '220s0477': ['101', '250'], '270n0160': ['411', '410', '100', '270'], '270s0250': ['410', '411', '270', '100'] };
    const features = oakton.map(s => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [s.lon, s.lat] }, properties: { stopId: s.stopId, stopName: s.stopName, routeIds: routes[s.stopId] } })) as GeoJSON.Feature[];
    const card = openStop({ 'pace-bus': { type: 'FeatureCollection', features } }, 'pace-bus::220s0477')!;
    expect([...card.cardSiblingIdsByAgency['pace-bus']].sort()).toEqual(['220n0115', '220s0477']);
    expect([...card.cardRoutesByAgency['pace-bus']].sort()).toEqual(['101', '226', '250']);
    expect([...card.clicked.ownIds].sort()).toEqual(['220n0115', '220s0477']);
    expect(card.siblingIdsByAgency['pace-bus'].size).toBe(4);
  });
});
