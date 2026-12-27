import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffStopCards, loadStopCardCode, ROUTE_LIST_ROW, stopCardRows, UNLISTED_AT_STOP } from '../audit/stopCardDiffs.js';

// CIV-6400: ABQ Ride route 11 (4340) on Saturday, with its stop point at 1587 (Lomas @ University) and that stop's edges,
// cut from release-mxuic1o6. The app's stop card lists 11 there for 6–9 AM as "Irregular" (trips, no number); the compare
// read it as "no row", which sent two fixes after a route the card never dropped.
const fixture = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/abqride-11-saturday-1587.json'), 'utf8'));

describe('the compare builds the stop card\'s route list (CIV-6400)', () => {
  it('ABQ Ride 11 on Saturday 6–9 AM at stop 1587 reads "Irregular", as the card lists it', async () => {
    const code = await loadStopCardCode();
    const rows = stopCardRows(code, 'abqride', fixture.agency.features, fixture.stopEdges);
    expect(rows.get(`11|Saturday|amPeak|${ROUTE_LIST_ROW}`)?.get('1587')).toEqual({ figure: null, words: 'Irregular' });
    expect(rows.get('11|Saturday|amPeak|Downtown')?.get('1587')).toBeUndefined();
  });

  it('a route-list row that goes missing shows as a change, never as no change', async () => {
    const code = await loadStopCardCode();
    const withList = stopCardRows(code, 'abqride', fixture.agency.features, fixture.stopEdges);
    const without = stopCardRows({ ...code, periodBits: undefined }, 'abqride', fixture.agency.features, fixture.stopEdges);
    const found = diffStopCards('abqride', withList, without);
    expect(found.diffs).toContainEqual(expect.objectContaining({ where: `11 Saturday to ${ROUTE_LIST_ROW}, amPeak`, base: 'Irregular', change: 'no row' }));
  });
});

// CIV-7675: a stop the route has no value at and that is on none of its rows' stop lists. The card still lists the route there from the
// stop's own point, but the compare never went to the stop, so it missed what the line said.
describe('the compare reads every stop the card lists a route at (CIV-7675)', () => {
  type Feature = { geometry: { type: string }; properties: Record<string, unknown> };
  const PER_STOP = ['stopHeadways', 'stopPeriodHeadways', 'stopPeriodCoverageHeadways'] as const;
  /** Route 11's file with stop 1587 off every row, its point kept as it is. */
  const offRows = (): Feature[] => (structuredClone(fixture.agency.features) as Feature[]).map(f => {
    const p = f.properties;
    if (Array.isArray(p.stopOrder)) p.stopOrder = p.stopOrder.filter(s => s !== '1587');
    for (const field of PER_STOP) if (p[field]) p[field] = Object.fromEntries(Object.entries(p[field] as object).filter(([s]) => s !== '1587'));
    return f;
  });
  /** The same with the point's note of when 11 runs cleared, so the card lists nothing. */
  const unlisted = () => offRows().map(f => (f.geometry.type === 'Point' ? { ...f, properties: { ...f.properties, routePeriodBits: (f.properties.routeIds as string[]).map(() => 0) } } : f));
  const key = `11 Saturday to ${ROUTE_LIST_ROW}, amPeak`;
  const compare = async (before: Feature[], after: Feature[]) => {
    const code = await loadStopCardCode();
    const rows = (features: Feature[]) => stopCardRows(code, 'abqride', features as never, fixture.stopEdges);
    return diffStopCards('abqride', rows(before), rows(after)).diffs;
  };

  it('finds a change at a stop with no value on either side', async () => {
    expect(await compare(offRows(), unlisted())).toContainEqual(expect.objectContaining({ where: key, base: 'Irregular', change: 'no row' }));
  });

  it('reads a line that only lost its place on the rows as still there, not gone, and the other way round as not new', async () => {
    const at = (diffs: Awaited<ReturnType<typeof compare>>) => diffs.filter(d => d.where === key);
    expect(at(await compare(fixture.agency.features, offRows()))).toEqual([]);
    expect(at(await compare(offRows(), fixture.agency.features))).toEqual([]);
  });
});

// CIV-7683: MTD Champaign runs 70 under several route ids (GREY SATURDAY, GREY EVENING SATURDAY). The card joins them by number.
describe('the compare reads the route ids that share a number together (CIV-7683)', () => {
  type Feature = { geometry: { type: string }; properties: Record<string, unknown> };
  /** Route 11 under a second id too, which gives a number at stop 1587 where the first gives none. */
  const twoIds = (): Feature[] => {
    const own = structuredClone(fixture.agency.features) as Feature[];
    const second = own.filter(f => f.properties.day).map(f => ({
      ...f, properties: { ...f.properties, routeId: '4341', stopPeriodHeadways: { 1587: { amPeak: 30 } }, stopPeriodCoverageHeadways: { 1587: { amPeak: 30 } }, stopOwnDepartures: { 1587: { amPeak: 6 } }, stopOwnPeriodHeadways: { 1587: { amPeak: 30 } } },
    }));
    const points = own.filter(f => !f.properties.day).map(f => ({ ...f, properties: { ...f.properties, routeIds: [...(f.properties.routeIds as string[]), '4341'], routePeriodBits: [...(f.properties.routePeriodBits as number[]), (f.properties.routePeriodBits as number[])[0]] } }));
    return [...own.filter(f => f.properties.day), ...second, ...points];
  };
  it('gives the card every id on the stop\'s point, one with no row of its own too', async () => {
    const code = await loadStopCardCode();
    const features = (structuredClone(fixture.agency.features) as Feature[]).map(f => (f.properties.day ? f
      : { ...f, properties: { ...f.properties, routeIds: [...(f.properties.routeIds as string[]), 'RUBY EVENING'], routePeriodBits: [...(f.properties.routePeriodBits as number[]), 0] } }));
    const asked = new Set<string>();
    const build: typeof code.build = input => { for (const id of input.routesByAgency.abqride) asked.add(id); return code.build(input); };
    stopCardRows({ ...code, build }, 'abqride', features as never, fixture.stopEdges);
    expect(asked).toContain('RUBY EVENING');
  });
  it('keeps "Irregular" where only an id the stop\'s point doesn\'t list has a number, and gives that number its own row', async () => {
    const code = await loadStopCardCode();
    const own = fixture.agency.features as Feature[];
    const unlisted = twoIds().map(f => (f.properties.day ? f : own.find(o => o.properties.stopId === f.properties.stopId)!));
    const rows = stopCardRows(code, 'abqride', unlisted as never, fixture.stopEdges);
    const at = [...rows].filter(([key, stops]) => key.startsWith('11|Saturday|amPeak|') && stops.has('1587')).map(([key]) => key);
    expect(at).toContain(`11|Saturday|amPeak|${ROUTE_LIST_ROW}`);
    const others = at.filter(key => !key.endsWith(ROUTE_LIST_ROW));
    expect(others.length).toBeGreaterThan(0);
    expect(others.every(key => key.endsWith(UNLISTED_AT_STOP))).toBe(true);
  });
  it('gives the number the second id has, and no "Irregular" line for the first', async () => {
    const code = await loadStopCardCode();
    const rows = stopCardRows(code, 'abqride', twoIds() as never, fixture.stopEdges);
    const at = [...rows].filter(([key, stops]) => key.startsWith('11|Saturday|amPeak|') && stops.has('1587'));
    expect(at.length).toBeGreaterThan(0);
    expect(at.map(([, stops]) => stops.get('1587')!.figure)).toContain(30);
    expect(at.map(([key]) => key)).not.toContain(`11|Saturday|amPeak|${ROUTE_LIST_ROW}`);
  });
  it('reports a planted change in one id\'s number, under the shared route number', async () => {
    const code = await loadStopCardCode();
    const slower = twoIds().map(f => (f.properties.routeId !== '4341' ? f
      : { ...f, properties: { ...f.properties, stopPeriodHeadways: { 1587: { amPeak: 60 } }, stopPeriodCoverageHeadways: { 1587: { amPeak: 60 } }, stopOwnPeriodHeadways: { 1587: { amPeak: 60 } } } }));
    const read = (features: Feature[]) => stopCardRows(code, 'abqride', features as never, fixture.stopEdges);
    const { diffs } = diffStopCards('abqride', read(twoIds()), read(slower));
    expect(diffs.length).toBeGreaterThan(0);
    expect(diffs.every(d => d.where.startsWith('11 Saturday') && d.what.includes('1587'))).toBe(true);
  });
});
