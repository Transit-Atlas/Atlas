import { describe, expect, it } from 'vitest';
import { addOffListDepartures, applyLoneTripStops as applyWith, rowDayReader, type RowDay } from '../loneTripStops';
import { usualWeekdayDepartures, withKeptWeekdays } from '../loneTripDays';
import { buildStopsIndex } from '../stopFeatures';
import type { GtfsData } from '../../types/gtfs';
import type { GeoJsonFeature } from '../geojson-types';
import { WEEKDAYS, type RawRouteDepartures } from '../../types/gtfs';

// CIV-4537 (Ryan: "A trip that runs alone on its pattern that day never sets a route's frequency; it still shows as the first or
// last trip and at its stops"): a lone trip stays out of every route figure and lands in the stop field of its route's row.
const group = (departureTimes: number[], extra: Partial<RawRouteDepartures> = {}): RawRouteDepartures[] => WEEKDAYS.map(day => ({
  route: '2', dir: '0', day, routeType: '3', modeName: 'Bus', gaps: departureTimes.slice(1).map((t, i) => t - departureTimes[i]),
  serviceSpan: { start: departureTimes[0], end: departureTimes[departureTimes.length - 1] }, tripCount: departureTimes.length,
  serviceIds: ['1'], warnings: [], ...extra, departureTimes,
}));

// computeRawDepartures keeps a lone group out of its result (transit-phase1.test.ts), so no route figure can read it.
type Rows = Parameters<typeof applyWith<{ properties: Record<string, unknown> }>>;
/** The rows' own counts hold no other trip unless a test says so. */
const applyLoneTripStops = (slots: Rows[0], groups: Rows[1], stopTimes: Rows[2], noDirection: Rows[3] = new Set(), day: RowDay = { weekday: undefined, calls: undefined, arrivesOnly: () => false }, slug?: string) =>
  applyWith(slots, groups, stopTimes, noDirection, () => day, slug);

const lone = group([282], { shapeId: 'early', headsign: 'B - Bus Terminal', lone: true, loneTripIds: ['early'] });

const NO_WEEKDAYS = { activeServiceIdsByCalendarDay: new Map<string, Set<string>>(), frequencyTemplateTripIds: new Set<string>() };

describe('applyLoneTripStops', () => {
  const stopTimes = new Map([
    ['early', [
      { stop_id: 'S1', stop_sequence: '1', departure_time: '04:42:00' },
      { stop_id: 'S2', stop_sequence: '2', departure_time: '04:50:00' },
      { stop_id: 'S3', stop_sequence: '3', departure_time: '04:58:00', pickup_type: '1' },
      { stop_id: 'S4', stop_sequence: '4', departure_time: '05:10:00' },
    ]],
  ]);
  const row = (headsign: string) => ({ properties: { routeId: '2', directionId: 0, headsign } as Record<string, unknown> });
  const slot = { shortName: '2', dirId: '0', day: 'Weekday' };

  it('gives each boardable stop its departure on the row of the same route, direction, day and headsign', () => {
    const main = row('Bus Terminal');
    const same = row('B - Bus Terminal');
    applyLoneTripStops([[main, slot], [same, slot]], lone, stopTimes);
    expect(main.properties.stopLoneDepartures).toBeUndefined();
    // The last stop and the drop-off-only stop have nothing to board.
    expect(same.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
  });

  describe('CIV-7059: a Weekday row lists one day of lone trips', () => {
    // RTC 382 at Chauveau: 9:10 on two dates, 9:12 on the rest, and 11:12 every day.
    const at = (id: string, time: string): [string, { stop_id: string; stop_sequence: string; departure_time: string }[]] =>
      [id, [{ stop_id: 'S1', stop_sequence: '1', departure_time: time }, { stop_id: 'END', stop_sequence: '2', departure_time: '23:00:00' }]];
    const trips = new Map([at('mon', '09:10:00'), at('rest', '09:12:00'), at('daily', '11:12:00'), at('usual', '10:00:00')]);
    const on = (id: string, days: readonly string[]) => group([1], { headsign: 'Bus Terminal', lone: true, loneTripIds: [id] }).filter(g => days.includes(g.day));
    /** The row's own weekday, and the minutes its own count holds at S1. */
    const day = (weekday: RowDay['weekday'], ...mins: number[]): RowDay => ({ weekday, calls: new Map([['S1', mins]]), arrivesOnly: () => false });
    const read = (loneGroups: RawRouteDepartures[], rowDay: RowDay, stopOrder?: string[]) => {
      const feature = row('Bus Terminal');
      if (stopOrder) feature.properties.stopOrder = stopOrder;
      applyLoneTripStops([[feature, slot]], loneGroups, trips, new Set(), rowDay);
      return feature.properties.stopLoneDepartures;
    };
    const rest = ['Tuesday', 'Wednesday', 'Thursday', 'Friday'];

    it("keeps the trips of the row's own weekday", () => {
      expect(read([...on('mon', ['Monday']), ...on('rest', rest), ...on('daily', WEEKDAYS)], day('Wednesday', 552, 672)))
        .toEqual({ S1: [552, 672] });
    });
    it('keeps one other weekday where the row has no trip there on its own, so the line stays', () => {
      expect(read([...on('mon', ['Monday']), ...on('rest', ['Friday'])], day('Wednesday'))).toEqual({ S1: [550] });
    });
    it('keeps one weekday where the direction has none of its own (Marin 625 at 40472: 3:29 on three days, 3:46 on Fridays)', () => {
      expect(read([...on('mon', ['Monday', 'Tuesday', 'Thursday']), ...on('rest', ['Friday'])], day(undefined))).toEqual({ S1: [550] });
    });
    it("leaves another weekday's trip out of the rows' own figures where the usual trips leave that part of the day", () => {
      expect(read(on('mon', ['Monday']), day('Wednesday', 600))).toBeUndefined();
    });
    it('lists those usual trips in its place at a stop no row lists (BC Ferries at Swartz Bay), never where only another row counts them', () => {
      const groups = day('Wednesday', 600);
      expect(read(on('mon', ['Monday']), groups, ['S2'])).toEqual({ S1: [600] });
      expect(read(on('mon', ['Monday']), groups, ['S1', 'S2'])).toBeUndefined();
    });
    it("lists them where the row's own count holds them, marked so the card never adds them twice (SEPTA T5)", () => {
      const feature = row('Bus Terminal');
      Object.assign(feature.properties, { stopOrder: ['S1'], stopOwnDepartures: { S1: { midday: 1 } } });
      applyLoneTripStops([[feature, slot]], on('mon', ['Monday']), trips, new Set(), day('Wednesday', 600));
      expect(feature.properties).toMatchObject({ stopLoneDepartures: { S1: [600] }, stopLoneInOwn: { S1: [600] } });
      // Capital Metro 550 at 5542: the usual trip leaves at the one-off trip's own minute.
      const same = row('Bus Terminal');
      Object.assign(same.properties, { stopOrder: ['S1'], stopOwnDepartures: { S1: { midday: 1 } } });
      applyLoneTripStops([[same, slot]], on('mon', ['Monday']), trips, new Set(), day('Wednesday', 550));
      expect(same.properties).toMatchObject({ stopLoneDepartures: { S1: [550] }, stopLoneInOwn: { S1: [550] } });
    });
    it("never lists more of them than the row's own count holds (CTA 119's 12:49 AM ends short of 119th Street)", () => {
      const feature = row('Bus Terminal');
      Object.assign(feature.properties, { stopOrder: ['S1'], stopOwnDepartures: { S1: { midday: 1 } } });
      applyLoneTripStops([[feature, slot]], on('mon', ['Monday']), trips, new Set(), day('Wednesday', 600, 552));
      expect(feature.properties.stopLoneDepartures).toBeUndefined();
    });
    it('counts two usual trips in one minute once, as the row does, so the stop keeps its line', () => {
      const feature = row('Bus Terminal');
      Object.assign(feature.properties, { stopOrder: ['S1'], stopOwnDepartures: { S1: { midday: 1 } } });
      applyLoneTripStops([[feature, slot]], on('mon', ['Monday']), trips, new Set(), day('Wednesday', 600, 600));
      expect(feature.properties).toMatchObject({ stopLoneDepartures: { S1: [600] }, stopLoneInOwn: { S1: [600] } });
    });
    it("reads the destination's weekday and list where they differ from the direction's, less the buses that only arrive", () => {
      const own = { shortName: '2', dirId: '0', dayType: 'Weekday', serviceId: 'wk', headsign: 'Bus Terminal', inGroup: false, inHeadsign: true };
      const read = rowDayReader({
        headsignOf: f => f.properties.headsign as string | null, representativeWeekday: { group: new Map([['2::0', 'Monday']]), headsign: new Map([['2::0::Bus Terminal', 'Wednesday']]) }, ...NO_WEEKDAYS,
        stopDepsByGroup: new Map([['2::0::Weekday', new Map([['S1', [550]]])]]), stopDepsByHeadsignGroup: new Map([['2::0::Weekday::Bus Terminal', new Map([['S1', [552]], ['END', [1380]]])]]),
        tripGroupByTripId: new Map([['rest', [own]]]), stopTimesByTripId: trips,
      });
      const at = read(row('Bus Terminal'), slot);
      expect([at.weekday, at.calls?.get('S1'), at.arrivesOnly('S1', 552), at.arrivesOnly('END', 1380)]).toEqual(['Wednesday', [552], false, true]);
      expect(read(row(null as unknown as string), slot)).toMatchObject({ weekday: 'Monday' });
    });
    it("counts one day's trips at a stop no row lists where the destination's weekday isn't the direction's", () => {
      // The one-off trips: 9:10 on Mondays, the direction's day, and 9:12 on Fridays, the destination's. The off-list step adds the direction's.
      const trip = (inGroup: boolean, inHeadsign: boolean) => [{ shortName: '2', dirId: '0', dayType: 'Weekday', serviceId: 'wk', headsign: 'Bus Terminal', inGroup, inHeadsign }];
      const tripGroupByTripId = new Map([['mon', trip(true, false)], ['rest', trip(false, true)]]);
      const rowDayOf = rowDayReader({
        headsignOf: f => f.properties.headsign as string | null, representativeWeekday: { group: new Map([['2::0', 'Monday']]), headsign: new Map([['2::0::Bus Terminal', 'Friday']]) }, ...NO_WEEKDAYS,
        stopDepsByGroup: new Map(), stopDepsByHeadsignGroup: new Map([['2::0::Weekday::Bus Terminal', new Map([['S1', [552]]])]]), tripGroupByTripId, stopTimesByTripId: trips,
      });
      const at = (stopOrder: string[]) => {
        const feature = row('Bus Terminal');
        feature.properties.stopOrder = stopOrder;
        const slots: Rows[0] = [[feature, slot]];
        applyWith(slots, [...on('mon', ['Monday']), ...on('rest', ['Friday'])], trips, new Set(), rowDayOf as Rows[4], undefined);
        addOffListDepartures(slots, tripGroupByTripId, trips);
        return feature.properties.stopLoneDepartures;
      };
      expect(at(['S2', 'S3'])).toEqual({ S1: [550] });
      // Where the row lists the stop, its own count is the destination's day, and so is the one-off trip.
      expect(at(['S1', 'S2'])).toEqual({ S1: [552] });
    });
    it('lists the usual weekday where the destination has no count of its own at a stop another row lists, never the busy day picked for the row', () => {
      // One trip from Monday to Thursday, 9:12, and two on Fridays, 10:00 and 11:12: the row's day is Friday.
      const own = (serviceId: string, inHeadsign: boolean) => [{ shortName: '2', dirId: '0', dayType: 'Weekday', serviceId, headsign: 'Bus Terminal', inGroup: false, inHeadsign }];
      const friday = new Map([['S1', [600, 672]]]);
      const rowDayOf = rowDayReader({
        headsignOf: f => f.properties.headsign as string | null, representativeWeekday: { group: new Map([['2::0', 'Friday']]), headsign: new Map([['2::0::Bus Terminal', 'Friday']]) },
        activeServiceIdsByCalendarDay: new Map(WEEKDAYS.map(d => [d, new Set([d === 'Friday' ? 'fri' : 'thu'])])), frequencyTemplateTripIds: new Set(),
        stopDepsByGroup: new Map(), stopDepsByHeadsignGroup: new Map([['2::0::Weekday::Bus Terminal', friday]]), stopTimesByTripId: trips,
        tripGroupByTripId: new Map([['rest', own('thu', false)], ['usual', own('fri', true)], ['daily', own('fri', true)]]),
      });
      const listed = (counted?: Record<string, unknown>) => {
        const feature = row('Bus Terminal'), other = row('Airport');
        other.properties.stopOrder = ['S1', 'END'];
        Object.assign(feature.properties, counted);
        applyWith([[feature, slot], [other, slot]], on('rest', ['Monday', 'Tuesday', 'Wednesday', 'Thursday']), trips, new Set(), rowDayOf as Rows[4], undefined);
        return feature.properties.stopLoneDepartures;
      };
      expect(listed()).toEqual({ S1: [552] });
      // Where the row counts Friday's two, its list stays Friday's.
      expect(listed({ stopOwnDepartures: { S1: { midday: 2 } } })).toEqual({ S1: [600, 672] });
    });
    it('the usual weekday is the list the most weekdays share, then the number of trips most have, the smaller on a tie', () => {
      const week = (monToThu: number[], fri: number[]) => usualWeekdayDepartures([monToThu, monToThu, monToThu, monToThu, fri]);
      expect(week([1587], [1587, 1601])).toEqual([1587]); // TransLink N19 to New West at 10399: 2:27 AM, and 2:41 on Fridays
      expect(week([963], [900])).toEqual([963]); // CTA 3 to King Drive & 79th at 2234: 4:03 PM, not Friday's 3:00
      expect(week([969], [900, 906])).toEqual([969]); // the same at 2243, one trip on most weekdays
      expect(usualWeekdayDepartures([[575], [581, 655], [575], [581, 655], [575]])).toEqual([575]); // PVTA UMG to UMass at 58
      expect(week([1045, 1091], [1045])).toEqual([1045, 1091]); // Metro-North 3 to Bridgeport: 5:25 and 6:11 PM, one on Fridays
      expect(week([], [900])).toEqual([900]); // Fridays only: the other days have no bus there and aren't compared
      expect(usualWeekdayDepartures([[900], [901], [902, 990], [903], []])).toEqual([900]); // no two share a list, most have one
      expect(usualWeekdayDepartures([[900], [901, 990], [], [], []])).toEqual([900]); // a tie: the smaller
      expect(usualWeekdayDepartures([[600, 900], [600, 901], [601, 902], [600], []])).toEqual([600, 900]); // each part of the day on its own
    });
    it('keeps every weekday at the one named stop (Broome 28 at 2826, #2256)', () => {
      const at2826 = new Map([...trips].map(([id, stops]) => [id, stops.map(st => (st.stop_id === 'S1' ? { ...st, stop_id: '2826' } : st))]));
      const kept = (slug: string) => {
        const feature = row('Bus Terminal');
        feature.properties.routeId = '28';
        applyLoneTripStops([[feature, { ...slot, shortName: '28', dirId: '1' }]], [...on('mon', ['Monday']), ...on('rest', rest)].map(g => ({ ...g, route: '28', dir: '1' })), at2826, new Set(), { ...day('Wednesday'), calls: new Map([['2826', [552]]]) }, slug);
        return feature.properties.stopLoneDepartures;
      };
      expect(kept('broome')).toEqual({ 2826: [550, 552] });
      expect(kept('rtc-quebec')).toEqual({ 2826: [552] });
    });
    it('keeps them only in the part of the day a line is named for (Nanaimo 8 to VIU, 3 to 7 PM, #2284)', () => {
      const every = [600, 923].map(mins => ({ mins, onRowDay: false, weekdays: new Set([1]) }));
      expect(withKeptWeekdays('nanaimo', '8', '1', '104186', every, [863])).toEqual([863, 923]);
      expect(withKeptWeekdays('nanaimo', '8', '0', '104186', every, [863])).toEqual([863]);
      expect(withKeptWeekdays('go', 'LW', '0', 'AL', every, [863])).toEqual([863]);
      // CTA 53 to Pulaski Orange Line at 12832: 3:11 on Mondays and 3:12 on the other days stay 2 trips, where 5 leave (CIV-7065).
      const night = [191, 192].map(mins => ({ mins, onRowDay: mins === 192, weekdays: new Set([mins === 192 ? 1 : 0]) }));
      expect(withKeptWeekdays('cta', '53', '0', '12832', night, [192])).toEqual([191, 192]);
      expect(withKeptWeekdays('cta', '53', '1', '12832', night, [192])).toEqual([192]);
    });
    it('does so for a row of one-off trips alone, which never gets a stop list', () => {
      const feature = row('Bus Terminal'), other = row('Division Street');
      other.properties.stopOrder = ['S2'];
      applyLoneTripStops([[other, slot], [feature, slot]], on('mon', ['Monday']), trips, new Set(), day('Wednesday', 600));
      expect(feature.properties.stopLoneDepartures).toEqual({ S1: [600] });
    });
  });

  it('CIV-5483 (#1414): a raw "B - Bus Terminal" trip finds the row named by its display headsign, not the first row', () => {
    // Kingston 2 weekday: rows carry display names ("Division Street" first, "Bus Terminal"); the 04:42 lone trip carried the
    // feed's raw "B - Bus Terminal" and fell to Division Street, so the stop card filed it there and Bus Terminal had no row.
    const division = row('Division Street');
    const terminal = row('Bus Terminal');
    applyLoneTripStops([[division, slot], [terminal, slot]], lone, stopTimes);
    expect(division.properties.stopLoneDepartures).toBeUndefined();
    expect(terminal.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
  });

  it('CIV-5483: with inferred directions, the destination row in the other direction takes the trip before the first row', () => {
    // Kingston has no direction_id: the 04:42 lone trip was direction 0, its Bus Terminal row direction 1, so it fell to Division Street.
    const division = row('Division Street');
    const terminal = { properties: { routeId: '2', directionId: 1, headsign: 'Bus Terminal' } as Record<string, unknown> };
    applyLoneTripStops([[division, slot], [terminal, { ...slot, dirId: '1' }]], lone, stopTimes, new Set(['2']));
    expect(division.properties.stopLoneDepartures).toBeUndefined();
    expect(terminal.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
  });

  // CIV-5483 dry run 49236534993: where the feed gives direction_id, the trip's direction is the agency's. A headsign naming the
  // origin or a via point matched a row going the other way, so outbound trips were filed under the inbound row.
  const outbound = (headsign: string, at: number, tripId: string) =>
    group([at], { route: '2', dir: '1', shapeId: tripId, headsign, lone: true, loneTripIds: [tripId] });
  const times = (tripId: string, hhmm: string) => new Map([[tripId, [
    { stop_id: 'A', stop_sequence: '1', departure_time: `${hhmm}:00` },
    { stop_id: 'B', stop_sequence: '2', departure_time: `${hhmm}:00` },
  ]]]);
  const dir1 = { ...slot, dirId: '1' };

  it('CIV-5483: NJT 400 Saturday 07:02 (direction 1 to Sicklerville, headsign "400 PHILADELPHIA GP OUTLETS") stays in direction 1', () => {
    const toPhiladelphia = { properties: { routeId: '2', directionId: 0, headsign: '400 PHILADELPHIA GP OUTLETS' } as Record<string, unknown> };
    const toBlackwood = { properties: { routeId: '2', directionId: 1, headsign: '400 BLACKWOOD' } as Record<string, unknown> };
    applyLoneTripStops([[toPhiladelphia, slot], [toBlackwood, dir1]], outbound('400 PHILADELPHIA GP OUTLETS', 422, 'njt'), times('njt', '07:02'));
    expect(toPhiladelphia.properties.stopLoneDepartures).toBeUndefined();
    expect(toBlackwood.properties.stopLoneDepartures).toEqual({ A: [422] });
  });

  it('CIV-5483: BARTA 14 04:51 (direction 1 to the Transportation Center, headsign "Wernersville/Womelsdorf") stays in direction 1', () => {
    const toWernersville = { properties: { routeId: '2', directionId: 0, headsign: 'Wernersville/Womelsdorf' } as Record<string, unknown> };
    const toCenter = { properties: { routeId: '2', directionId: 1, headsign: 'Wmd no Hospital' } as Record<string, unknown> };
    applyLoneTripStops([[toWernersville, slot], [toCenter, dir1]], outbound('Wernersville/Womelsdorf', 291, 'barta'), times('barta', '04:51'));
    expect(toWernersville.properties.stopLoneDepartures).toBeUndefined();
    expect(toCenter.properties.stopLoneDepartures).toEqual({ A: [291] });
  });

  it('falls back to the first row of the direction and day, and never touches another day', () => {
    const main = row('Bus Terminal');
    const saturday = row('Bus Terminal');
    applyLoneTripStops([[main, slot], [saturday, { ...slot, day: 'Saturday' }]], lone, stopTimes);
    expect(main.properties.stopLoneDepartures).toEqual({ S1: [282], S2: [290] });
    expect(saturday.properties.stopLoneDepartures).toBeUndefined();
  });
});

describe('a stop only lone trips serve is in the stops index (#2323)', () => {
  it('lists it, so it gets a dot on the map and a stop card', () => {
    const row = { type: 'Feature', geometry: null, properties: { stopOrder: ['S1', 'S2'], stopLoneDepartures: { S2: [282], LONE: [290] } } };
    const stop = (stop_id: string) => ({ stop_id, stop_name: `Stop ${stop_id}`, stop_lat: '44.2', stop_lon: '-76.5' });
    const gtfs = { stops: [stop('S1'), stop('S2'), stop('LONE'), stop('UNUSED')] } as unknown as GtfsData;
    expect(Object.keys(buildStopsIndex([row] as unknown as GeoJsonFeature[], gtfs)).sort()).toEqual(['LONE', 'S1', 'S2']);
  });
});
