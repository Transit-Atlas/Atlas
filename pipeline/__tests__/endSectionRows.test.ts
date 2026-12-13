import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { type DirectionTrip } from '../tripSets';
import { stampStretchShadow } from '../tripSetShadow';
import { directionStretches } from '../stretchDirections';
import { endSectionKeys, endSectionTrips, withEndSections, type EndSectionRow, type EndSectionTrips } from '../endSectionRows';
import type { DirectionStretches, Stretch } from '../tripSets';

const every = (from: number, to: number, step: number) => { const out: number[] = []; for (let m = from; m <= to; m += step) out.push(m); return out; };

/**
 * CIV-3802: GO Lakeshore West westbound. Every train runs the trunk to the last main stop; the hourly ones go on to one more
 * stop (their last, an arrival), a few go on to a second. Rows stood for the longest tail their stops cover, so the one row
 * read the longest pattern's name and the middle pattern had no row. Only a direction-day an agency names in endSectionRows
 * changes; every other direction keeps today's rows.
 */
describe('endSectionRows (CIV-3802): a named direction-day\'s rows stand for the section their pattern ends on', () => {
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 11 }, (_, i) => `t${i}`);
  trunk.forEach((id, i) => coords.set(id, [43.6 + i * 0.02, -79.4 + i * 0.02]));
  coords.set('w', [43.85, -79.2]);
  coords.set('c', [43.87, -79.18]);
  const stamp = (keys?: Set<string>, day = 'Weekday') => {
    const trips: DirectionTrip[] = [];
    const add = (prefix: string, stops: string[], starts: number[]) => {
      for (const m of starts) {
        trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i * 3, ...(i === stops.length - 1 ? { final: true } : {}) })) });
      }
    };
    add('a', trunk, every(377, 1320, 60));
    add('b', [...trunk, 'w'], every(407, 1320, 60).filter(m => ![707, 1007, 1127].includes(m)));
    add('c', [...trunk, 'w', 'c'], [707, 1007, 1127]);
    const d = directionStretches('LW::0::Weekday', trips, id => coords.get(id));
    const rows = [
      { properties: { dirId: '0', headsign: 'Aldershot', stopOrder: trunk } as Record<string, unknown> },
      { properties: { dirId: '0', headsign: 'West Harbour', stopOrder: [...trunk, 'w'] } as Record<string, unknown> },
      { properties: { dirId: '0', headsign: 'Confederation', stopOrder: [...trunk, 'w', 'c'] } as Record<string, unknown> },
      { properties: { dirId: '0', headsign: 'Oakville', stopOrder: trunk.slice(0, 5) } as Record<string, unknown> },
    ];
    stampStretchShadow(rows, new Map([['LW::0::Weekday', d]]), f => ({ group: 'LW', dirId: f.properties.dirId as string, day }), f => f.properties.stopOrder as string[], undefined, undefined, undefined, undefined, keys);
    return { d, props: rows.map(r => r.properties) };
  };
  const named = () => endSectionKeys([{ routeShortName: 'LW', directionId: 0, day: 'Weekday', reason: 'test' }]);
  type Meta = { tails: Array<{ refStop: string; trips: number; notThrough?: string[]; rows?: { cadence: Record<string, number> } }> };

  it('the fixture has the line\'s shape: no tail of its own for the stops past the trunk', () => {
    const { d, props } = stamp();
    expect(d.tails).toHaveLength(0);
    expect(props.map(p => p.stretchRole)).toEqual(['main', 'main', 'main', 'variant']);
  });

  it('named: the main row, a West Harbour section row and a Confederation section row', () => {
    const { props } = stamp(named());
    expect(props.map(p => p.stretchRole)).toEqual(['main', 'tail', 'tail', 'variant']);
    expect(props[1].stretchIndex).not.toBe(props[2].stretchIndex);
    expect(props.map(p => p.stretchCovers)).toEqual([['main'], [props[1].stretchIndex], [props[2].stretchIndex], undefined]);
  });

  it('named: a section is read at its last stop over every train that reaches it, arrivals included', () => {
    const { props } = stamp(named());
    const meta = props[1].stretchMeta as Meta;
    const w = meta.tails[props[1].stretchIndex as number];
    const c = meta.tails[props[2].stretchIndex as number];
    expect([w.refStop, c.refStop]).toEqual(['w', 'c']);
    // every train past the trunk reaches West Harbour (the Confederation ones pass it); only the three go on to Confederation
    expect(w.trips).toBe(every(407, 1320, 60).length);
    expect(c.trips).toBe(3);
    expect(w.notThrough).toEqual([]);
    expect(c.notThrough).toEqual([]);
  });

  it('named: the main row reads the trunk\'s figure and the West Harbour row its own, wherever the section publishes one', () => {
    const { props } = stamp(named());
    const main = (props[0].stretchMeta as { main: { rows: { cadence: Record<string, number> } } }).main.rows.cadence;
    const west = (props[1].stretchMeta as Meta).tails[props[1].stretchIndex as number].rows!.cadence;
    expect([main.midday, west.midday]).toEqual([30, 60]);
    // the figure's periods are the rows' periods: the card reads a stretch only where the row stands for it (rowStretchReading)
    expect(props[0].stretchRowPeriods).toEqual(Object.keys(main).filter(k => main[k] != null));
    expect(props[1].stretchRowPeriods).toEqual(Object.keys(west).filter(k => west[k] != null));
  });

  it('named: the variant keeps no row and the direction\'s own figures are unchanged', () => {
    const base = stamp().props;
    const after = stamp(named()).props;
    for (const field of ['stretchPeriodHeadway', 'stretchPeriodCoverage', 'routeFilterHeadwayByPeriod', 'directionFilterHeadwayByPeriod', 'routeRunsByPeriod']) {
      expect(after.map(p => p[field])).toEqual(base.map(p => p[field]));
    }
    expect(after[3].stretchRole).toBe('variant');
  });

  it('a key for another direction or day changes nothing', () => {
    const base = stamp().props;
    const keys = endSectionKeys([{ routeShortName: 'LW', directionId: 1, day: 'Weekday', reason: 'x' }, { routeShortName: 'LW', directionId: 0, day: 'Saturday', reason: 'x' }, { routeShortName: 'KI', directionId: 0, day: 'Weekday', reason: 'x' }]);
    expect(stamp(keys).props).toEqual(base);
  });

  it('GO names only Lakeshore West westbound on weekdays (agency-only: the shared rename got 4 of 16 wrong)', () => {
    const config = JSON.parse(readFileSync(new URL('../../config/agencies/go.json', import.meta.url), 'utf8')) as { endSectionRows?: EndSectionRow[] };
    expect([...endSectionKeys(config.endSectionRows)]).toEqual(['LW::0::Weekday']);
    for (const slug of ['ttc', 'niagara', 'octranspo', 'septa', 'mbta', 'nyct-subway']) {
      const other = JSON.parse(readFileSync(new URL(`../../config/agencies/${slug}.json`, import.meta.url), 'utf8')) as { endSectionRows?: EndSectionRow[] };
      expect(other.endSectionRows).toBeUndefined();
    }
  });

  it('RIPTA names only route 20 southbound on weekdays (CIV-4198): the Airport row reads its own trips, not the Elmwood Ave stretch', () => {
    const config = JSON.parse(readFileSync(new URL('../../config/agencies/ripta.json', import.meta.url), 'utf8')) as { endSectionRows?: EndSectionRow[] };
    expect([...endSectionKeys(config.endSectionRows)]).toEqual(['20::1::Weekday']);
    for (const row of config.endSectionRows ?? []) expect(row.issue && row.date && row.reason).toBeTruthy();
  });

  it('only RIPTA 20 southbound chooses which trips a section reads; GO names no choice, so its rule is unchanged (CIV-4198)', () => {
    const rows = (slug: string) => (JSON.parse(readFileSync(new URL(`../../config/agencies/${slug}.json`, import.meta.url), 'utf8')) as { endSectionRows?: EndSectionRow[] }).endSectionRows;
    expect([...endSectionTrips(rows('go')).keys()]).toEqual([]);
    expect([...endSectionTrips(rows('ripta')).keys()]).toEqual(['20::1::Weekday']);
  });
});

/**
 * CIV-4198: RIPTA 20 southbound. Every bus runs the trunk and then the airport road; 7 end at the Airport, 17 go on through it to
 * Job Lot. The Airport pattern ends on no tail of its own (its tail, the airport road, is the one the Job Lot buses share), so its row
 * fell back to the trunk's figure. Opt-in `trips` on the row: 'ending' reads only the buses that end on a section, 'reaching' every bus
 * that reaches it. Both leave one row per section.
 */
describe('endSectionRows trips (CIV-4198): which trips an end section reads', () => {
  const coords = new Map<string, [number, number]>();
  const trunk = Array.from({ length: 11 }, (_, i) => `t${i}`);
  // The main stretch runs to r0 (a third pattern, the short turn, ends there); the airport road is what the other two add.
  const road = ['r1', 'r2', 'r3', 'r4', 'ap'];
  const lot = ['j0', 'j1', 'j2'];
  const main = [...trunk, 'r0'];
  [...main, ...road, ...lot].forEach((id, i) => coords.set(id, [43.6 + i * 0.01, -79.4 + i * 0.01]));
  const key = '20::1::Weekday';
  const stamp = (mode?: EndSectionTrips) => {
    const trips: DirectionTrip[] = [];
    const add = (prefix: string, stops: string[], starts: number[]) => {
      for (const m of starts) trips.push({ tripId: `${prefix}${m}`, visits: stops.map((stopId, i) => ({ stopId, minutes: m + i * 2, ...(i === stops.length - 1 ? { final: true } : {}) })) });
    };
    // 7 Airport buses (hourly), 17 Job Lot buses (every 30), and 8 short turns that end at the main stretch's last stop.
    add('a', [...main, ...road], every(480, 840, 60));
    add('j', [...main, ...road, ...lot], every(360, 840, 30));
    add('s', main, every(600, 810, 30));
    const d = directionStretches(key, trips, id => coords.get(id));
    const rows = [
      { properties: { dirId: '1', headsign: 'Airport', stopOrder: [...main, ...road] } as Record<string, unknown> },
      { properties: { dirId: '1', headsign: 'Job Lot', stopOrder: [...main, ...road, ...lot] } as Record<string, unknown> },
    ];
    const keys = endSectionKeys([{ routeShortName: '20', directionId: 1, day: 'Weekday', reason: 'test', ...(mode ? { trips: mode } : {}) }]);
    const modes = endSectionTrips([{ routeShortName: '20', directionId: 1, day: 'Weekday', reason: 'test', ...(mode ? { trips: mode } : {}) }]);
    stampStretchShadow(rows, new Map([[key, d]]), f => ({ group: '20', dirId: '1', day: 'Weekday' }), f => f.properties.stopOrder as string[], undefined, undefined, undefined, undefined, keys, modes);
    return { d, props: rows.map(r => r.properties) };
  };
  type Meta = { tails: Array<{ refStop: string; trips: number }> };
  const stoodFor = (props: Array<Record<string, unknown>>, i: number) => (props[i].stretchMeta as Meta).tails[props[i].stretchIndex as number];

  it('the fixture: the Airport buses share the airport road with the Job Lot buses, so the road is one tail', () => {
    const { d } = stamp();
    expect(d.tails.map(t => t.stops)).toEqual([road]);
  });

  const tailsOf = (props: Array<Record<string, unknown>>) => (props[0].stretchMeta as Meta).tails;

  it('no choice: the sections are added beside the tail, as before', () => {
    const { props } = stamp(undefined);
    expect(tailsOf(props).map(t => t.refStop)).toHaveLength(3);
    expect(props.map(p => p.stretchRole)).toEqual(['tail', 'tail']);
  });

  it('ending: the Airport row reads only the buses that end at the Airport; the tail on its run stays but gets no card line, one row per section', () => {
    const { props } = stamp('ending');
    const tails = tailsOf(props);
    expect(tails).toHaveLength(3);
    expect(tails.slice(1).map(t => t.refStop)).toEqual(['ap', 'j2']);
    expect(props.map(p => p.stretchIndex)).toEqual([1, 2]);
    expect(stoodFor(props, 0)).toMatchObject({ refStop: 'ap', trips: 7 });
    expect(stoodFor(props, 1)).toMatchObject({ refStop: 'j2', trips: 17 });
  });

  it('reaching: the Airport row reads every bus that reaches it, through buses included, as the existing tail does; no second row for the same stops', () => {
    const { props } = stamp('reaching');
    const tails = tailsOf(props);
    expect(tails).toHaveLength(2);
    expect(tails[1].refStop).toBe('j2');
    expect(props.map(p => p.stretchRole)).toEqual(['tail', 'tail']);
    expect(props.map(p => p.stretchIndex)).toEqual([0, 1]);
    expect(stoodFor(props, 0).trips).toBe(24);
    expect(props[0].stretchNamedRow).toBe(true);
  });

  it('every choice leaves the direction\'s own figures and the main row unchanged', () => {
    const base = stamp(undefined).props;
    for (const mode of ['ending', 'reaching'] as const) {
      const after = stamp(mode).props;
      for (const field of ['stretchPeriodHeadway', 'stretchPeriodCoverage', 'routeFilterHeadwayByPeriod', 'directionFilterHeadwayByPeriod', 'routeRunsByPeriod']) {
        expect(after.map(p => p[field])).toEqual(base.map(p => p[field]));
      }
    }
  });

  it('reaching drops a by-trips tail that a section repeats, and keeps every other tail', () => {
    const stretch = (stops: string[], extra: Partial<Stretch> = {}): Stretch => ({ kind: 'tail', stops, refStop: stops[0], lengthKm: 1, times: [], nightTimes: [], tripCount: 1, ...extra });
    const reads = () => ({ times: [1], nightTimes: [1], tripCount: 1, countedTrips: new Set(['x']) });
    const d = {
      key, main: stretch(['m0', 'm1'], { kind: 'main' }), regularPatternCount: 2, variantTripCount: 0, timesAtStop: reads,
      tails: [stretch(['e0', 'e1']), stretch(['j0', 'j1'], { byTrips: true }), stretch(['k0', 'k1'], { byTrips: true })],
    } as unknown as DirectionStretches;
    const patterns = [['m0', 'm1', 'e0', 'e1'], ['m0', 'm1', 'e0', 'e1', 'j0', 'j1']];
    const out = withEndSections(d, patterns, 'reaching');
    expect(out.tails.map(t => t.stops.join())).toEqual(['e0,e1', 'k0,k1', 'j0,j1']);
    expect(out.tails.map(t => !!t.endSection)).toEqual([false, false, true]);
    const ending = withEndSections(d, patterns, 'ending');
    expect(ending.tails.map(t => [t.stops.join(), !!t.coveredByEndSection, !!t.endSection])).toEqual([['e0,e1', true, false], ['k0,k1', false, false], ['e0,e1', false, true], ['j0,j1', false, true]]);
  });
});
