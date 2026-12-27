import { describe, expect, it } from 'vitest';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { ownEdgesAtStop } from '../stretchPeriods';
import { buildStopRoutes } from '../../shared/stopRoutes';
import { noNumberRowLabel } from '../../shared/noticeCopy';
import { stopOwnEdgeText } from '../../shared/stopEdgeWords';
import { periodEdgeText } from '../../shared/effectiveHeadway';

// CIV-6520: a row read on its own path (splitPathStop) is measured at a stop only some of its buses pass, so each other stop on its card needs its own times.
const at = (...times: string[]) => times.map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });

describe('a stop on a row read on its own path keeps its own times (CIV-6520)', () => {
  // Citilink 41 to Central Station, weekday PM peak. Stop 90's six buses, and a measuring stop on one path that two of them pass.
  const stop90 = at('15:08', '15:38', '16:08', '16:38', '17:38', '18:38');
  const deps = new Map([['90', stop90], ['729', at('15:23', '16:23')]]);
  const measuring = ownEdgesAtStop(deps.get('729')!);

  it('writes the slowdown read from the stop\'s own buses where the measuring stop has none', () => {
    expect(measuring.pmPeak).toBeUndefined();
    const edges = stopPeriodEdges(deps, '729', measuring, ['90', '729'], true)!;
    expect(edges['90'].ownEdge?.pmPeak).toEqual(ownEdgesAtStop(stop90).pmPeak);
    expect(stopOwnEdgeText({ stopPeriodEdges: edges }, '90', 'pmPeak')).toBe(periodEdgeText({ until: 16 * 60 + 38, every: 30, then: 60 }));
    // The measuring stop's own departures too, with no edge of its own: it has none.
    expect(edges['729']).toEqual({ pmPeak: [15 * 60 + 23, 16 * 60 + 23, 2] });
  });

  it('writes the stop\'s own count even where the measuring stop has the same one', () => {
    const same = new Map([['a', at('7:10', '8:10')], ['ref', at('7:05', '8:05')]]);
    expect(stopPeriodEdges(same, 'ref', {}, ['a'], true)).toEqual({ a: { amPeak: [430, 490, 2] } });
    expect(stopPeriodEdges(same, 'ref', {}, ['a', 'ref'])).toBeNull();
  });

  it('any other row is written as before', () => {
    expect(stopPeriodEdges(deps, '729', measuring, ['90'])!['90'].ownEdge).toBeUndefined();
  });
});

describe('a stop\'s right trip count never becomes "Irregular" (CIV-6520)', () => {
  // The Bus P76 to Addison Road at 3000851, weekday evening: one bus leaves, at 7:08 PM. Its branch has too few buses for a number.
  const card = (splitPathStop: string | undefined, ownCount = 1, rowCount = ownCount) => {
    const properties = {
      routeId: 'P76', routeShortName: 'P76', agencySlug: 'pgc', day: 'Weekday', directionId: 0, headsign: 'ADDISON RD STATION', stretchRole: 'tail', stretchIndex: 0,
      stopOrder: ['s', 'x', 'end'], stopHeadways: { s: 50, x: 50, end: 50 }, stopPeriodHeadways: { s: { midday: 50, ...(ownCount > 2 ? { evening: 70 } : {}) } }, stopPeriodCoverageHeadways: { s: { evening: 50 } },
      departuresByHour: { 19: rowCount }, ...(ownCount > 2 ? { headwayByPeriod: { evening: 70 } } : {}), stopOwnDepartures: { s: { evening: ownCount } }, stopOwnPeriodHeadways: { s: {} },
      stopPeriodEdges: { s: { evening: ownCount ? [1148, 1148, ownCount] : [0, 0, 0] } }, ...(splitPathStop ? { splitPathStop } : {}),
      stretchMeta: { tails: [{ refStop: 'x', stops: ['s', 'x'], periods: {} }] },
      pieceReadings: { pieces: [{ kind: 'branch', index: 0, stopCount: 2, refStop: 'x', periods: { evening: { t: 'limited' } }, stops: ['s', 'x'] }] },
    };
    return buildStopRoutes({ siblingIdsByAgency: { pgc: new Set(['s']) }, routesByAgency: { pgc: new Set(['P76']) },
      layers: { pgc: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties }] } }, day: 'Weekday', period: 'evening', branchReadings: true } as never).flatMap(r => r.branches);
  };

  it('reads the bus that leaves the stop', () => {
    const [row] = card('32065');
    expect(row.periodText).toBeUndefined();
    expect(row.rowHeadway).toBeNull();
    expect(row.tripsText?.replace(/\u2060/g, '').replace(/\s/g, ' ')).toBe('1 trip from 7–8 PM');
  });

  it('four buses or more, too uneven for a number, stay "Irregular", as on the route card', () => {
    expect(card('32065', 3)[0].periodText).toBeUndefined();
    expect(card('32065', 4)[0].periodText).toBe(noNumberRowLabel({ nightView: false }));
  });

  it("a tail row reads this stop's bus where more of its buses leave other stops (CIV-7670, Yuma 5 at 509)", () => {
    const [row] = card(undefined, 1, 2);
    expect([row.periodText, row.tripsText?.replace(/\u2060/g, '').replace(/\s/g, ' ')]).toEqual([undefined, '1 trip from 7–8 PM']);
    expect(card(undefined, 4, 8)[0].periodText).toBe(noNumberRowLabel({ nightView: false }));
  });

  it('a row with no second path reads its branch as before', () => {
    expect(card(undefined)[0].periodText).toBe(noNumberRowLabel({ nightView: false }));
  });
});

describe('a stop on a row read on its own path names its own first or last bus (CIV-6520)', () => {
  // COTA 8 to Great Southern, Sunday evening: every 30 at KARNORS, where both paths pass. The row is measured on one path: every 60 until 9:47 PM.
  const karnors = at('19:09', '19:39', '20:09', '20:40', '21:09'), onePath = at('19:47', '20:47', '21:47');
  const row = (splitPathStop: string | undefined, here: number[], headway: number, everyStop = splitPathStop != null, period = 'evening') => {
    const deps = new Map([['s', here], ['x', onePath]]), measuring = ownEdgesAtStop(onePath);
    const properties = {
      routeId: '008', routeShortName: '8', agencySlug: 'cota', day: 'Sunday', directionId: 0, headsign: 'GREAT SOUTHERN', stretchRole: 'tail', stretchIndex: 0,
      stopOrder: ['s', 'x', 'end'], stopHeadways: { s: headway, x: 60, end: 60 }, stopPeriodHeadways: { s: { [period]: headway } }, stopPeriodCoverageHeadways: { s: { [period]: headway } },
      departuresByHour: { 19: 2, 20: 2, 21: 1 }, headwayByPeriod: { [period]: headway }, stopOwnDepartures: { s: { [period]: here.length } }, stopOwnPeriodHeadways: { s: { [period]: headway } },
      rowMeasuringStopEdge: measuring, stopPeriodEdges: stopPeriodEdges(deps, 'x', measuring, ['s'], everyStop) ?? undefined, ...(splitPathStop ? { splitPathStop } : {}),
      stretchMeta: { tails: [{ refStop: 'x', stops: ['s', 'x'], periods: {} }] },
    };
    const rows = buildStopRoutes({ siblingIdsByAgency: { cota: new Set(['s']) }, routesByAgency: { cota: new Set(['008']) },
      layers: { cota: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties }] } }, day: 'Sunday', period, branchReadings: true } as never).flatMap(r => r.branches);
    return { text: rows[0]?.periodText?.replace(/\u2060/g, '').replace(/\u00a0/g, ' '), number: rows[0]?.rowHeadway };
  };

  it('the measuring stop has an end time of its own, at another pace', () => {
    expect(ownEdgesAtStop(onePath).evening).toMatchObject({ until: 1307, every: 60 });
  });
  it('names the stop\'s last bus', () => {
    expect(row('x', karnors, 30).text).toBe('every 30 min until 9:09 PM');
  });
  it('names the stop\'s first bus', () => {
    expect(row('x', at('20:40', '21:10', '21:40', '22:10', '22:40'), 30).text).toBe('every 30 min from 8:40 PM');
  });
  it('takes no end time at a pace the card doesn\'t show', () => {
    const line = row('x', karnors, 45);
    expect(line.number).toBe(45);
    expect(line.text ?? '').not.toContain('every 30');
  });
  it('any other row keeps its number alone, as before', () => {
    expect(row(undefined, karnors, 30).text).not.toBe('every 30 min until 9:09 PM');
    // Even where the file holds an edge read at this stop.
    expect(row(undefined, karnors, 30, true).text).not.toBe('every 30 min until 9:09 PM');
  });
});
