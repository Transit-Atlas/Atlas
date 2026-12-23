import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { nameFirstBuses } from '../firstBusEdge';
import { routePartwayEdge } from '../partwayEdge';
import { periodEdgeText } from '../periodEdgeWords';
import { compareSide, listEdgeText } from '../effectiveHeadway';

// CIV-6903: route lists name the early buses again (Ryan's CIV-5882 pick), and a day's first bus is named, not read as a slow part.
type Edge = { from: number; every: number; before?: number; early?: number[]; est?: number[]; stretch?: 'main' };
const dir = (directionId: number, period: string, value: number, edge?: Edge, first?: number) => ({
  directionId, stretchRole: 'main', stretchMeta: { main: { period: { [period]: value }, ...(first != null ? { span: { first, last: 1400 } } : {}) } },
  ...(edge ? { stretchPeriodEdge: { [period]: { stretch: 'main', ...edge } } } : {}),
}) as unknown as ShapeProperties;

describe('a list row reading Irregular names the early buses (CIV-6903)', () => {
  const early = { from: 681, every: 40, before: 95 };
  it('BC Transit Fraser Valley 34, Saturday midday: reads the card words, only when asked for', () => {
    const rows = [dir(0, 'midday', 95, early)];
    expect(periodEdgeText(routePartwayEdge(rows, 'midday', true)!)).toBe('At 9:46 AM, then every 40 min from 11:21 AM');
    expect(routePartwayEdge(rows, 'midday')).toBeUndefined();
  });
  it('keeps CIV-5966\'s check: a slower other direction keeps Irregular', () => {
    expect(routePartwayEdge([dir(0, 'midday', 95, early), dir(1, 'midday', 90)], 'midday', true)).toBeUndefined();
  });
  it('keeps Irregular where the other direction already runs before the time, not where it starts the same way', () => {
    const at = (p: ShapeProperties, first: number, hours: number[]) => {
      Object.assign(p.stretchMeta!.main!, { span: { first, last: 1400 }, departuresByHour: Object.fromEntries(hours.map(h => [h, 1])) });
      return p;
    };
    const slow = () => at(dir(0, 'midday', 95, early), 586, [9, 11, 12, 13, 14]);
    expect(routePartwayEdge([slow(), at(dir(1, 'midday', 40), 545, [9, 10, 11, 12, 13, 14])], 'midday', true)).toBeUndefined();
    const same = at(dir(1, 'midday', 95, { ...early, from: 676 }), 581, [9, 11, 12, 13, 14]);
    expect(routePartwayEdge([slow(), same], 'midday', true)).toBeDefined();
  });
  it('OC Transpo 24, Sunday midday: a longer wait in the other direction keeps Irregular, never words no card row has', () => {
    expect(routePartwayEdge([dir(0, 'midday', 61, { from: 642, every: 31, before: 61 }), dir(1, 'midday', 60)], 'midday', true)).toBeUndefined();
  });
  it('MTA Bus BM4: another direction running with no figure keeps Irregular; one with no trips then does not', () => {
    const other = (hours: number[]) => ({ directionId: 1, stretchRole: 'main', stretchMeta: { main: { period: { midday: null }, departuresByHour: Object.fromEntries(hours.map(h => [h, 1])) } } }) as unknown as ShapeProperties;
    expect(routePartwayEdge([dir(0, 'midday', 95, early), other([10])], 'midday', true)).toBeUndefined();
    expect(routePartwayEdge([dir(0, 'midday', 95, early), other([7])], 'midday', true)).toBeDefined();
  });
  it('New York Bx1, Sunday AM peak: another direction every 20 since 5:59 AM keeps Irregular (CIV-6933)', () => {
    const slow = dir(0, 'amPeak', 78, { from: 477, every: 21, before: 39, early: [438] }, 438);
    const other = Object.assign(dir(1, 'amPeak', 20, undefined, 359));
    other.stretchMeta!.main!.departuresByHour = { 5: 1, 6: 3, 7: 3, 8: 3 };
    expect(routePartwayEdge([slow, other], 'amPeak', true)).toBeUndefined();
    other.stretchMeta!.main!.departuresByHour = {};
    expect(routePartwayEdge([slow, other], 'amPeak', true)).toBeDefined();
  });
  it('GO 16, Saturday midday: a slow part that gives a number stays Irregular', () => {
    expect(routePartwayEdge([dir(0, 'midday', 70, { from: 693, every: 35, before: 70 })], 'midday', true)).toBeUndefined();
  });
});

describe('the day\'s first bus is named (CIV-6903, UGA B weekday AM peak)', () => {
  const uga = (first: number) => dir(0, 'amPeak', 80, { from: 470, every: 15, before: 30, est: [470, 440] }, first);
  const words = (p: ShapeProperties) => { nameFirstBuses(p); return periodEdgeText(p.stretchPeriodEdge!.amPeak!); };
  it('names 7:20 AM on the card, and the list follows', () => {
    const p = uga(440);
    expect(words(p)).toBe('At 7:20 AM, then every 15 min from 7:50 AM');
    expect(p.stretchPeriodEdge!.amPeak!.est).toEqual([470, 440]);
    expect(periodEdgeText(routePartwayEdge([p], 'amPeak', true)!)).toBe('At 7:20 AM, then every 15 min from 7:50 AM');
  });
  it('replaces the fields it changes and never the objects in them, and names the stamped headline too', () => {
    const edge = { from: 470, every: 15, before: 30 };
    const p = Object.assign(uga(440), { directionReading: { amPeak: { headway: 15, edge } } }) as ShapeProperties;
    const before = p.stretchPeriodEdge!.amPeak!;
    nameFirstBuses(p);
    expect(before.early).toBeUndefined();
    expect(edge).not.toHaveProperty('early');
    expect(p.directionReading!.amPeak!.edge!.early).toEqual([440]);
  });
  it('names it on the card\'s Shared stretch line, read from pieceReadings (SamTrans 130)', () => {
    const p = uga(440), tail = { t: 'tail', v: 80, from: 470, every: 15, before: 30 };
    p.stretchMeta!.main!.refStop = 'S1';
    p.pieceReadings = { pieces: [{ kind: 'trunk', index: 0, stopCount: 9, refStop: 'S1', periods: { amPeak: tail } }] } as unknown as ShapeProperties['pieceReadings'];
    nameFirstBuses(p);
    expect(p.pieceReadings!.pieces[0].periods.amPeak).toMatchObject({ early: [440] });
    expect(tail).not.toHaveProperty('early');
  });
  it('Edmonton 411 toward Bethel: a time read at the last stop is never named as the first bus of a direction read elsewhere', () => {
    const row = (refStop: string) => ({ directionId: 1, stretchRole: 'main', departureSpan: { first: 400, last: 1450 }, rowPeriodEdgeStop: 'S8214',
      rowPeriodEdge: { amPeak: { from: 430, every: 20, before: 30 } }, stretchMeta: { main: { refStop, span: { first: 375, last: 1433 }, period: {} } } }) as unknown as ShapeProperties;
    const read = (refStop: string) => { const p = row(refStop); nameFirstBuses(p); return periodEdgeText(p.rowPeriodEdge!.amPeak!); };
    expect(read('22225')).toBe('every 30 min, then every 20 from 7:10 AM');
    expect(read('S8214')).toBe('At 6:40 AM, then every 20 min from 7:10 AM');
  });
  it('leaves a slow part with an earlier bus alone', () => {
    expect(words(uga(410))).toBe('every 30 min, then every 15 from 7:50 AM');
  });
});

describe('a list marks worked-out times "about" in plain text (CIV-6903)', () => {
  it('a trimmed edge keeps the marks its own words name, a slow start\'s among them, and no others (CIV-6523)', () => {
    const est = (edge: Edge) => routePartwayEdge([dir(0, 'amPeak', 80, edge)], 'amPeak', edge.before != null)?.est;
    expect(est({ from: 470, every: 15, est: [470, 999] })).toEqual([470]);
    expect(est({ from: 470, every: 15, before: 30, early: [440], est: [440] })).toEqual([440]);
    expect(est({ from: 470, every: 15 })).toBeUndefined();
  });
  const words = 'At 7:20 AM, then every 15 min from 7:50 AM';
  it('marks exactly the times Atlas worked out', () => {
    expect(listEdgeText(words, [440, 470])).toBe('At about 7:20 AM, then every 15 min from about 7:50 AM');
    expect(listEdgeText(words, [470])).toBe('At 7:20 AM, then every 15 min from about 7:50 AM');
    expect(listEdgeText(words, undefined)).toBe(words);
  });
});

it('a compare row, which shows a number only, keeps Irregular for a route that names its early buses (CIV-6903)', () => {
  const row = { headway: 15, limited: false, colorHeadway: 80, edge: { from: 470, every: 15, before: 30, early: [440] }, edgeText: 'x' };
  expect(compareSide(row)).toEqual({ headway: null, limited: false, noRegular: true });
  expect(compareSide({ ...row, colorHeadway: 30 }).headway).toBe(15);
});
