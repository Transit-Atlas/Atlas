// CIV-5405: the stand-in until / from (rowSubstituteEdge) is words for a row that has a figure. The dry run showed it beside rows
// with none: AVTA 785 weekday evening "Irregular · every 23 min until 7:58 PM", CATA 08 Sunday AM peak "2 trips from 8–9 AM ·
// every 30 min from 7:51 AM". A row with no cadence gets no "every N min".
import { describe, expect, it } from 'vitest';
import { substituteEdgeText } from '../stopEdgeWords';

const row = { rowSubstituteEdge: { evening: { until: 19 * 60 + 48, every: 30, stop: '3068' } } } as never;

describe('substituteEdgeText (CIV-5405)', () => {
  it('words a row that has a figure: YRT 85 evening reads until 7:48 PM', () => {
    expect(substituteEdgeText(row, 'evening', true)).toMatch(/7:48 PM/);
  });
  it('gives nothing beside a row with no figure (Irregular, or a trip count)', () => {
    expect(substituteEdgeText(row, 'evening', false)).toBeUndefined();
  });
});

import { buildStopRoutes, substituteBesideFigure } from '../stopRoutes';
import go41 from './fixtures/go-41-weekday-5405.json';

describe('substituteBesideFigure (CIV-5405)', () => {
  it('is false for a row with no stand-in, or for the whole day', () => {
    expect(substituteBesideFigure({} as never, 'evening', undefined)).toBe(false);
    expect(substituteBesideFigure(row, 'all', undefined)).toBe(false);
  });
  it('is false for a row whose card reads no figure in the period (no departures: a trip count or Irregular)', () => {
    expect(substituteBesideFigure({ ...(row as object), departuresByHour: { 19: 1, 20: 1 } } as never, 'evening', undefined)).toBe(false);
  });
});

// CIV-5405, found on live data 2026-12-15: the check read the row's figure, not the buses at the stop, so a stop where 1 or 2 of them
// come said "every 59 min until 12:59 AM", in another stop's clock time.
describe('the stand-in until / from at a stop that counts the row\'s own buses', () => {
  const plain = (t: string | undefined) => t?.replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' ');
  const at = (stop: string, period: 'late' | 'midday' | 'amPeak', layer: unknown = go41) => buildStopRoutes({
    siblingIdsByAgency: { go: new Set([stop]) }, routesByAgency: { go: new Set([(go41.features[0].properties as { routeId: string }).routeId]) },
    layers: { go: layer as GeoJSON.FeatureCollection }, day: 'Weekday', period,
  })[0]?.branches.find(b => b.headsign === 'Pickering GO');
  it('GO 41 at stop 00144, weekday 11 PM-2 AM, 2 buses: reads its trips, no "every"', () => {
    const row = at('00144', 'late');
    expect(row?.periodText).toBeUndefined();
    expect(plain(row?.tripsText)).toBe('2 trips from 11 PM–2 AM'); // without the stop-edges file, which narrows it to 1 AM
  });
  it('stop 00312, 3 of its buses, 11:03 PM, 12:03 and 1:00 AM: its own frequency, never 00634\'s 12:59 AM (CIV-6061)', () => {
    const row = at('00312', 'late');
    expect(row?.periodText).toBeUndefined();
    expect(row?.rowHeadway).toBe(59);
  });
  it('legitimate: a stop whose own buses end early keeps its own until', () => {
    const own = structuredClone(go41) as unknown as { features: { properties: Record<string, unknown> }[] };
    for (const f of own.features) f.properties.stopPeriodEdges = { '00312': { late: [1383, 1500, 3], ownEdge: { late: { until: 1500, every: 59 } } } };
    expect(plain(at('00312', 'late', own)?.periodText)).toBe('every 59 min until 1 AM');
  });
  it('legitimate: a stop with no counts of its own (older data) keeps the stand-in', () => {
    const older = structuredClone(go41) as unknown as { features: { properties: Record<string, unknown> }[] };
    for (const f of older.features) delete (f.properties.stopOwnDepartures as Record<string, unknown>)['00312'];
    expect(plain(at('00312', 'late', older)?.periodText)).toMatch(/^every 59 min until 12:59/);
  });
  it('a stop with counts but none in the period never reads the trips the row makes elsewhere', () => {
    const none = structuredClone(go41) as unknown as { features: { properties: { stopOwnDepartures?: Record<string, Record<string, number>> } }[] };
    for (const f of none.features) delete f.properties.stopOwnDepartures?.['00144']?.late;
    const row = at('00144', 'late', none);
    expect(row?.periodText).toBeUndefined();
    expect(row?.tripsText ?? '').not.toMatch(/trip/);
  });
});

import fcx from './fixtures/chapel-hill-fcx-weekday-5405.json';
import type { TimePeriod } from '../cardTypes';

// CIV-3861 (Ryan, 2026-12-03, "1. Drop them"): a destination with no trips at the stop in the period is left off. A row kept for its line
// alone slipped past it and read "Irregular".
describe('a row kept for its line, at a stop where none of its buses come in the period', () => {
  const at = (stop: string, period: TimePeriod) => buildStopRoutes({
    siblingIdsByAgency: { ch: new Set([stop]) }, routesByAgency: { ch: new Set([(fcx.features[0].properties as { routeId: string }).routeId]) },
    layers: { ch: fcx as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period,
  }).flatMap(r => r.branches).filter(b => b.headsign === 'Westbound');
  it('Chapel Hill FCX westbound at 8552246, weekday AM peak: no row (was "Irregular")', () => {
    expect(at('8552246', 'amPeak')).toEqual([]);
  });
  it('legitimate: the same stop at midday, 21 buses, keeps its row', () => {
    expect(at('8552246', 'midday')).toHaveLength(1);
  });
});

import cta125 from './fixtures/cta-125-weekday-5405.json';

describe('a destination with no buses at the stop in the period (CIV-5405)', () => {
  const at = (period: TimePeriod) => buildStopRoutes({
    siblingIdsByAgency: { cta: new Set(['4626']) }, routesByAgency: { cta: new Set([(cta125.features[0].properties as { routeId: string }).routeId]) },
    layers: { cta: cta125 as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period,
  }).flatMap(r => r.branches).map(b => b.headsign);
  it('CTA 125 at 4626, weekday midday: Chestnut\'s 3 buses only (Mies Van Der Rohe & Pearson read "every 16 min until 9:33 AM")', () => {
    expect(at('midday')).toEqual(['Chestnut & Mies Van Der Rohe']);
  });
  it('legitimate: in the PM peak, when its 12 buses come, it keeps its row', () => {
    expect(at('pmPeak')).toContain('Mies Van Der Rohe & Pearson');
  });
});
