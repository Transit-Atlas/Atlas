import { describe, expect, it } from 'vitest';
import { buildStopRoutes, stopRouteDirectionGap, stopRouteLineHeadway, stopRowHeadway, stopRowRangeLow } from '../../../shared/stopRoutes';
import type { ShapeProperties } from '../../../shared/cardTypes';

// CIV-7604 and CIV-7605: the card's side. UTA 750 on a weekday evening: Ogden's trains come every 60, and the 50 came from North Temple's.
type Row = { headsign: string; own: number; every: number; more?: object };
const card = (rows: Row[], more: object = {}) => {
  const features = rows.map(({ headsign, own, every, more: rowMore }, i) => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
    properties: {
      routeId: '750', shortName: '750', directionId: 0, day: 'Weekday', headsign, stretchRole: 'tail', stretchIndex: i, stretchCovers: ['main', i], headwayByPeriod: { evening: every }, headway: every,
      stopHeadways: { S: 60 }, stopPeriodHeadways: { S: { evening: 60 } }, stopPeriodRangeLows: { S: { evening: 50 } },
      stopOwnDepartures: { S: { evening: own } }, stopOwnPeriodHeadways: { S: { evening: every } }, departuresByHour: { 19: 1, 20: 1, 21: 1, 22: 1 }, ...more, ...rowMore,
    } as unknown as ShapeProperties,
  }));
  return buildStopRoutes({
    siblingIdsByAgency: { uta: new Set(['S']) }, routesByAgency: { uta: new Set(['750']) }, layers: { uta: { type: 'FeatureCollection', features } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'evening',
  })[0].branches;
};
const says = (rows: ReturnType<typeof card>, headsign: string) => {
  const b = rows.find(r => r.headsign === headsign)!;
  return [stopRowRangeLow(b, 'evening'), stopRowHeadway(b, 'evening')];
};

describe('a stop\'s range on a destination\'s line (CIV-7604)', () => {
  it('leaves it off where another destination\'s trains are in it, and keeps the line\'s own number', () => {
    const rows = card([{ headsign: 'Ogden', own: 4, every: 60 }, { headsign: 'North Temple', own: 4, every: 60 }]);
    expect(says(rows, 'Ogden')).toEqual([null, 60]);
    // Live gaps are still judged against the direction's usual wait.
    expect(stopRouteDirectionGap(rows, 'evening')).toBe(50);
  });
  it('keeps it on a line kept by name, at its stops, day and part of the day only (London 02 at WESTPHA1, Sunday midday)', () => {
    const range = (stop: string, day = 'Sunday', headsign = '2B Natural Science via Dundas') => {
      const row = (sign: string, i: number) => ({
        type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
        properties: {
          routeId: '02', routeShortName: '02', directionId: 1, day, headsign: sign, stretchRole: 'tail', stretchIndex: i, stretchCovers: ['main', i], headwayByPeriod: { midday: 30 }, headway: 30, stopHeadways: { [stop]: 30 },
          stopPeriodHeadways: { [stop]: { midday: 30 } }, stopPeriodRangeLows: { [stop]: { midday: 18 } }, stopOwnDepartures: { [stop]: { midday: 9 } }, stopOwnPeriodHeadways: { [stop]: { midday: 30 } }, departuresByHour: { 9: 2, 10: 2, 11: 2, 12: 2, 13: 1 },
        } as unknown as ShapeProperties,
      });
      const rows = buildStopRoutes({
        siblingIdsByAgency: { london: new Set([stop]) }, routesByAgency: { london: new Set(['02']) }, layers: { london: { type: 'FeatureCollection', features: [row(headsign, 0), row('Elsewhere', 1)] } as unknown as GeoJSON.FeatureCollection }, day, period: 'midday',
      })[0].branches;
      return stopRowRangeLow(rows.find(r => r.headsign === headsign)!, 'midday');
    };
    expect([range('WESTPHA1'), range('WESTPHA2'), range('WESTPHA1', 'Saturday'), range('WESTPHA1', 'Sunday', '2A Fanshawe College')]).toEqual([18, null, null, null]);
  });
  it('keeps it where every train here is the line\'s own (Newark Light Rail to Penn Station, "every 11–34")', () => {
    expect(says(card([{ headsign: 'Ogden', own: 4, every: 60 }]), 'Ogden')).toEqual([50, 60]);
    expect(says(card([{ headsign: 'Ogden', own: 4, every: 60 }, { headsign: 'North Temple', own: 0, every: 60 }]), 'Ogden')).toEqual([50, 60]);
  });
});

describe('the Shared stretch line\'s slow start (CIV-7605)', () => {
  const slowStart = { from: 1230, every: 10, before: 36 };
  const stretchMeta = { main: { stops: 10, refStop: 'm', trips: 50, edge: { evening: slowStart } }, tails: [{ refStop: 'a', stops: 3, km: 1, trips: 20 }, { refStop: 'b', stops: 3, km: 1, trips: 20 }] };
  const rows: Row[] = [{ headsign: 'Ogden', own: 4, every: 60 }, { headsign: 'North Temple', own: 4, every: 60 }];
  const line = (more: object) => card(rows, { stretchMeta, ...more })[0].sharedEdge?.text;
  it('goes at a stop where the direction\'s buses don\'t run it, and stays elsewhere', () => {
    expect(line({})).toBe('every 36 min, then every 10 from 8:30 PM');
    expect(line({ stopPeriodEdges: { S: { sharedOffPace: { evening: 64 } } } })).toBeUndefined();
  });
  const left = (signs: string[], more: object = {}, wait = 64) => {
    const b = card(rows, { stretchMeta, stopPeriodEdges: { S: { sharedOffPace: { evening: wait }, sharedTrips: { evening: { at: [1155, 1371, 9], signs } } } }, ...more })[0];
    return [b.sharedEdge, b.sharedTripsText?.replace(/[\u00a0\u2060]/g, m => (m === '\u00a0' ? ' ' : ''))];
  };
  it('stays with every bus\'s trips where one goes to a destination with no line (NJ Transit 113 to Plainfield at 16650)', () => {
    expect(left(['North Temple', 'Ogden', 'Plainfield'])).toEqual([undefined, '9 trips from 7–11 PM']);
    expect(left(['', 'North Temple', 'Ogden'])[1]).toBe('9 trips from 7–11 PM');
  });
  it('goes where every bus has a line, or where the number covers every wait here', () => {
    expect(left(['North Temple', 'Ogden'])).toEqual([undefined, undefined]);
    expect(left(['Plainfield'], { stopPeriodHeadways: { S: { evening: 30 } } }, 34)[1]).toBeUndefined();
    expect(left(['Plainfield'], { stopPeriodHeadways: { S: { evening: 30 } } }, 64)[1]).toBe('9 trips from 7–11 PM');
  });
  it('stays with the trips too where only a destination\'s own slowdown takes its number away (CIV-7588)', () => {
    const pace = { from: 1230, every: 21, before: 64 };
    const taken = (wait: number, signs: string[]) => card(rows, { rowPeriodEdge: { evening: pace }, stopPeriodHeadways: { S: { evening: 30 } }, stopPeriodEdges: { S: {
      offPace: { evening: [pace] }, offPaceWaits: { evening: [wait, wait] }, sharedTrips: { evening: { at: [1155, 1371, 9], signs } },
    } } })[0].sharedTripsText?.replace(/[\u00a0\u2060]/g, m => (m === '\u00a0' ? ' ' : ''));
    expect(taken(64, ['Plainfield'])).toBe('9 trips from 7–11 PM');
    expect(taken(64, ['North Temple', 'Ogden'])).toBeUndefined();
    expect(taken(34, ['Plainfield'])).toBeUndefined();
  });
  it('stays with the trips where only its number goes, beside a slow start this card never showed (SEPTA 67 at 973, NJ Transit 177 at 1396)', () => {
    const number = { stretchMeta: undefined, stopPeriodHeadways: { S: { evening: 30 } } };
    expect(left(['Plainfield'], number)[1]).toBe('9 trips from 7–11 PM');
    expect(left(['North Temple', 'Ogden'], number)[1]).toBeUndefined();
    expect(left(['Plainfield'], number, 34)[1]).toBeUndefined();
  });
  it('never adds trips beside a line whose words hold, or on a card that never had one', () => {
    const uneven = { main: { ...stretchMeta.main, edge: { evening: { from: 1230, every: 10 } } }, tails: stretchMeta.tails };
    expect(left(['Plainfield'], { stretchMeta: uneven })).toEqual([{ text: 'every 10 min from 8:30 PM', every: 10 }, undefined]);
    expect(left(['Plainfield'], { stretchMeta: undefined })).toEqual([undefined, undefined]);
  });
});

describe('a row whose slow start is left out, with buses that start late (CIV-7605)', () => {
  const edge = { from: 1230, every: 21, before: 64 };
  const row = (off: object) => card([{ headsign: 'Ogden', own: 4, every: 60 }], { rowPeriodEdge: { evening: edge }, rowMeasuringStopEdge: { evening: edge }, stopPeriodRangeLows: {}, stopPeriodEdges: { S: { offPace: { evening: [{ ...edge, ...off }] } } } })[0];
  it('says when its own buses start, or gives its trips: never the number alone', () => {
    const from = row({ late: true, instead: { t: 'tail', v: 100, every: 21, from: 1221 } });
    expect([from.periodText?.replace(/\u00a0/g, ' '), stopRowHeadway(from, 'evening')]).toEqual(['every 21 min from 8:21 PM', null]);
    const trips = row({ late: true });
    expect([trips.periodText, stopRowHeadway(trips, 'evening'), trips.tripsText != null]).toEqual([undefined, null, true]);
    expect(stopRowHeadway(row({}), 'evening')).toBe(60);
  });
  it('gives a branch line its trips too, where the row doesn\'t read its own buses', () => {
    const branch = (off: object) => card([{ headsign: 'Ogden', own: 4, every: 60 }], { stopOwnDepartures: undefined, stopOwnPeriodHeadways: undefined, stopPeriodRangeLows: {}, pieceReadings: { pieces: [{ kind: 'branch', index: 0, stopCount: 1, refStop: 'S', stops: ['S'], periods: { evening: { t: 'tail', v: 64, ...edge } } }] }, stopPeriodEdges: { S: { offPace: { evening: [{ ...edge, ...off }] } } } })[0];
    expect([branch({ late: true }).periodText, stopRowHeadway(branch({ late: true }), 'evening')]).toEqual([undefined, null]);
    expect(stopRowHeadway(branch({}), 'evening')).toBe(60);
  });
});

describe('a row whose buses leave here, beside one that starts too late for its number (CIV-7605)', () => {
  // Pace 606 at 757w0425: Woodfield's 11 buses have no wait saved under the older count, and only the Shared stretch line's number kept its row.
  const edge = { from: 1230, every: 26, before: 50 };
  const late = { rowPeriodEdge: { evening: edge }, stretchMeta: { main: { refStop: 'm', edge: { evening: edge } }, tails: [] } };
  const center = (offPace: object) => ({ headsign: 'Transportation Center', own: 3, every: 26, more: { ...late, stopPeriodEdges: { S: offPace } } });
  const woodfield = (own: number) => ({ headsign: 'Woodfield', own, every: 17, more: { stopPeriodHeadways: { S: {} }, stopPeriodDeparturesToward: { S: { evening: 17 } }, stopPeriodCoverageHeadways: { S: { evening: null } } } });
  const here = (own: number) => card([center({ offPace: { evening: [{ ...edge, late: true }] }, offPaceWaits: { evening: [175, 40] } }), woodfield(own)]);
  it('stays, with its trips and hours: its last bus can be long before the end (5:44 PM at 606w0005)', () => {
    const rows = here(11);
    expect(rows.map(r => r.headsign).sort()).toEqual(['Transportation Center', 'Woodfield']);
    expect(rows.find(r => r.headsign === 'Transportation Center')!.startsLate).toBe(true);
    expect(says(rows, 'Woodfield')[1]).toBeNull();
    expect(rows.find(r => r.headsign === 'Woodfield')!.tripsText).toMatch(/trips from/);
    expect(stopRouteLineHeadway(rows, 'evening')).toBeNull();
  });
  it('goes where none of its buses leave', () => {
    expect(here(0).map(r => r.headsign)).toEqual(['Transportation Center']);
  });
  it('needs no trips on the Shared stretch line: every bus here has a line', () => {
    const shared = { sharedOffPace: { evening: 40 }, sharedTrips: { evening: { at: [1155, 1371, 14], signs: ['Transportation Center', 'Woodfield'] } } };
    const rows = (own: number) => card([center({ offPace: { evening: [{ ...edge, late: true }] }, offPaceWaits: { evening: [175, 40] }, ...shared }), woodfield(own)]);
    expect(rows(11).map(r => r.sharedTripsText)).toEqual([undefined, undefined]);
    expect(rows(0)[0].sharedTripsText).toBeDefined();
  });
});

describe('the Shared stretch line beside a row that starts too late for its words (CIV-7605)', () => {
  // NJ Transit 165 at 1257, weekday PM peak: 23 buses, never more than 21 apart; the Parkway Express's own usual wait is 10.
  const edge = { from: 1230, every: 21, before: 30 };
  const line = (every: number) => stopRouteLineHeadway(card([
    { headsign: 'Westwood', own: 4, every: 44, more: { stopPeriodHeadways: { S: { evening: every } } } },
    { headsign: 'Parkway Express', own: 16, every: 10, more: { stopPeriodHeadways: { S: { evening: 10 } }, rowPeriodEdge: { evening: edge }, stopPeriodEdges: { S: { offPace: { evening: [{ ...edge, late: true }] }, offPaceWaits: { evening: [36, 21] } } } } },
  ], { stopPeriodRangeLows: {} }), 'evening');
  it('keeps the number the other rows give, where every wait fits it', () => {
    expect(line(21)).toBe(21);
  });
  it('goes where a wait is longer than that too', () => {
    expect(line(14)).toBeNull();
  });
});

describe('a line left with its trips by a change of pace (CIV-7605)', () => {
  const edge = { from: 1300, every: 39, before: 60 };
  const trips = (saved?: [number, number, number], own = 4) => {
    const more = { rowPeriodEdge: { evening: edge }, stopPeriodEdges: { S: { offPace: { evening: [{ ...edge, late: true }] }, offPaceWaits: { evening: [70, 70] }, ...(saved ? { offPaceTrips: { evening: saved } } : {}) } } };
    return card([{ headsign: 'Ogden', own, every: 60, more }])[0].tripsText?.replace(/[\u00a0\u2060]/g, m => (m === '\u00a0' ? ' ' : ''));
  };
  it('names this stop\'s own hours, not the measuring stop\'s (NJ Transit 2 at 43622, weekday PM peak)', () => {
    expect(trips()).toBe('4 trips from 7–11 PM');
    expect(trips([1170, 1310, 4])).toBe('4 trips from 7–10 PM');
  });
  it('gives 2 buses hours apart an hour each, and joins hours side by side (Metra UP-NW at Ogilvie, weekday PM peak: 4:35 and 6:35)', () => {
    expect(trips([1170, 1310, 2], 2)).toBe('2 trips from 7–8 PM and 9–10 PM');
    expect(trips([1170, 1230, 2], 2)).toBe('2 trips from 7–9 PM');
  });
  it('counts its own destination\'s buses, whatever the other count here says', () => {
    expect(trips([1170, 1310, 5])).toBe('5 trips from 7–10 PM');
    expect(trips([1170, 1310, 3])).toBe('3 trips from 7–10 PM');
  });
});
