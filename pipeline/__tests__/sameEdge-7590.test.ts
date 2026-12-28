import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds';
import { annotateRowEstimated } from '../estimatedEdges';
import { dropBareEndTimes, dropMarksBeforeLaterPass, laterPasses } from '../bareEndTimes';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { ownEdgesAtStop } from '../stretchPeriods';
import { nearPeriodEdge, rowOwnEdgeAtStop, rowOwnEdgeTextAtStop } from '../../shared/stopEdgeWords';
import { periodEdgeText } from '../../shared/effectiveHeadway';
import { attachStopEdges } from '../../shared/stopEdges';
import { buildStopRoutes, stopRowHeadway } from '../../shared/stopRoutes';
import type { ShapeProperties } from '../../shared/cardTypes';

// CIV-7590: a stop whose from / until words match its measuring stop's is marked, so the card can tell "the same" from "not known"
// and doesn't show a bare wait for a whole part of the day (Oakville 11 at stop 342, weekday Evening, last bus 9:23 PM).
const at = (h: number, m: number) => h * 60 + m;
const REF = 'ref';
const evening = [at(19, 23), at(20, 23), at(21, 23)];
/** One row's saved hours, and what the card says at `stop` where its row reads the measuring stop's words. */
function read(here: number[], ref = evening) {
  const measuring = ownEdgesAtStop(ref);
  const saved = stopPeriodEdges(new Map([[REF, ref], ['here', here]]), REF, measuring, [REF, 'here', 'noBuses']);
  const row = { rowMeasuringStopEdge: measuring, stopPeriodEdges: saved ?? undefined } as unknown as ShapeProperties;
  const shown = periodEdgeText(measuring.evening!);
  return { measuring, saved, text: (stop: string) => rowOwnEdgeTextAtStop(row, 'evening', stop, shown) };
}

describe('a stop with the measuring stop\'s own times (CIV-7590)', () => {
  it('is marked, and keeps "until 9:23 PM"', () => {
    const { measuring, saved, text } = read([...evening]);
    expect(measuring.evening).toEqual({ until: at(21, 23), every: 60 });
    expect(saved).toEqual({ here: { same: ['evening'] } });
    expect(text('here')).toBe(periodEdgeText({ until: at(21, 23), every: 60 }));
  });

  it('keeps its bare wait where an agency names it, for that route, day and part of the day only (VIA 25 at 93939, last bus 9:54)', () => {
    const { bareEndTimes } = JSON.parse(readFileSync(resolve('config/agencies/via.json'), 'utf8'));
    const left = (route: string, day: string) => dropBareEndTimes({ 93939: { same: ['evening', 'late'] }, other: { same: ['evening'] } }, bareEndTimes, route, day);
    expect(left('25', 'Weekday')).toEqual({ 93939: { same: ['late'] }, other: { same: ['evening'] } });
    expect(left('25', 'Saturday')?.[93939]).toEqual({ same: ['evening', 'late'] });
    expect(left('32', 'Weekday')?.[93939]).toEqual({ same: ['evening', 'late'] });
    expect(dropBareEndTimes({ 93939: { same: ['evening'] } }, bareEndTimes, '25', 'Weekday')).toBeNull();
  });

  it.each([
    ['broome', '8', 'Weekday', 'evening', ['844']], // nobody can board the 9:15 PM bus
    ['cta', '3', 'Saturday', 'late', ['2220']], // the 12:50 AM bus is Friday night's
    ['cta', '119', 'Sunday', 'late', ['7549', '7550', '17233']],
    ['septa', 'T5', 'Sunday', 'late', ['20949', '20950']],
  ] as const)('keeps a bare wait where the time would be wrong: %s %s, %s %s', (slug, route, day, period, stops) => {
    const { bareEndTimes } = JSON.parse(readFileSync(resolve(`config/agencies/${slug}.json`), 'utf8'));
    const edges = Object.fromEntries([...stops, 'other'].map(stop => [stop, { same: [period] }]));
    expect(dropBareEndTimes(edges, bareEndTimes, route, day)).toEqual({ other: { same: [period] } });
  });

  it('is not marked where the same buses pass again after the last time (Muncie\'s Mall loop: "until 8:47 PM", with buses at 8:50 and 9:05)', () => {
    const trip = (...times: string[]) => times.map((departure_time, i) => ({ stop_id: ['elm', 'mall', 'elm', 'end'][i], stop_sequence: i + 1, departure_time }));
    const left = (...trips: ReturnType<typeof trip>[]) => {
      const edges = { elm: { same: ['evening' as const] } };
      dropMarksBeforeLaterPass(edges, { evening: { until: at(20, 47), every: 15 } }, laterPasses(trips, new Map()));
      return edges;
    };
    expect(left(trip('20:47:38', '20:55:00', '21:05:15', '21:10:00'))).toEqual({});
    // Its second pass is before the last first pass, after the part of the day, or the end of the trip: the time stands.
    expect(left(trip('20:15:00', '20:20:00', '20:35:00', '20:40:00'))).toEqual({ elm: { same: ['evening'] } });
    expect(left(trip('20:47:38', '22:55:00', '23:05:00', '23:10:00'))).toEqual({ elm: { same: ['evening'] } });
    expect(left(trip('20:47:38', '20:55:00', '21:05:15'))).toEqual({ elm: { same: ['evening'] } });
  });

  it('is not marked where its last bus is one minute later: it saves and shows its own', () => {
    const { saved, text } = read(evening.map(t => t + 1));
    expect(saved?.here).toEqual({ evening: [at(19, 24), at(21, 24), 3] });
    expect(text('here')).toBe(periodEdgeText({ until: at(21, 24), every: 60 }));
  });

  it('is not marked where the same trip names another hour: 9:58 PM at one stop, 10:05 PM at the next', () => {
    const { saved, text } = read([at(19, 5), at(20, 5), at(21, 5), at(22, 5)], [at(19, 0), at(19, 58), at(20, 58), at(21, 58)]);
    expect(saved?.here.same).toBeUndefined();
    expect(saved?.here.evening).toEqual([at(19, 5), at(22, 5), 4]);
    expect(text('here')).not.toContain('9:58');
  });

  it('is not marked where only the wait differs: nothing is saved, and the card keeps its number', () => {
    const { saved, text } = read([at(19, 3), at(20, 3), at(21, 23)]);
    expect(saved).toBeNull();
    expect(text('here')).toBeUndefined();
  });

  it('names the time as worked out where this stop\'s was, not where only the measuring stop\'s was', () => {
    const marked = (stop: string) => {
      const { measuring, saved } = read([...evening]);
      const p = { rowMeasuringStop: REF, rowMeasuringStopEdge: measuring, stopPeriodEdges: saved } as unknown as Record<string, unknown>;
      annotateRowEstimated(p, new Map([['row', new Map([[stop, new Map([[at(21, 23), true]])]])]]), 'direction', 'row');
      return rowOwnEdgeAtStop(p as unknown as ShapeProperties, 'evening', 'here', periodEdgeText(measuring.evening!))?.est;
    };
    expect(marked('here')).toEqual([at(21, 23)]);
    expect(marked(REF)).toBeUndefined();
  });

  it('is neither an early end nor a late start within one wait of the period\'s edge', () => {
    expect(nearPeriodEdge({ until: at(22, 10), every: 60 }, 'evening')).toBe(true);
    expect(nearPeriodEdge({ from: at(19, 45), every: 60 }, 'evening')).toBe(true);
    expect(nearPeriodEdge({ until: at(21, 23), every: 60 }, 'evening')).toBe(false);
  });

  it('is not marked where the measuring stop\'s words are a slowdown, whose later wait this stop doesn\'t share', () => {
    const deps = new Map([[REF, evening], ['here', [...evening]]]);
    expect(stopPeriodEdges(deps, REF, { evening: { until: at(21, 23), every: 60 } }, [REF, 'here'])?.here?.same).toEqual(['evening']);
    expect(stopPeriodEdges(deps, REF, { evening: { until: at(21, 23), every: 60, then: 90 } }, [REF, 'here'])?.here?.same).toBeUndefined();
  });

  it('a stop the row has no buses at is never marked, and keeps only the number', () => {
    const { saved, text } = read([...evening]);
    expect(saved?.noBuses).toBeUndefined();
    expect(text('noBuses')).toBeUndefined();
  });
});

// Oakville Transit route 11, weekday trips only, from the feed of early December 2026.
describe('Oakville 11 to Clarkson GO at stop 342, weekday Evening (CIV-7590)', () => {
  beforeEach(() => { vi.stubEnv('ATLAS_BRANCH_READINGS', '1'); vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-09T12:00:00') }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it('reads "every 60 min until 9:23 PM", its last bus, not a bare "every 60" to 11 PM', async () => {
    const dir = resolve(__dirname, 'fixtures/oakville-11-7590');
    const zip = new JSZip();
    for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
    const built = await processAgencyFeeds(await zip.generateAsync({ type: 'nodebuffer' }), [], { slug: 'oakville' } as never);
    const features = attachStopEdges((JSON.parse(built.geojson) as GeoJSON.FeatureCollection).features, JSON.parse(built.stopEdgesJson), ['342']);
    const routeId = features.map(f => f.properties as unknown as ShapeProperties).find(p => p.stopHeadways?.['342'] != null)!.routeId!;
    const card = (list: GeoJSON.Feature[], stops = ['342']) => buildStopRoutes({ siblingIdsByAgency: { oakville: new Set(stops) }, routesByAgency: { oakville: new Set([routeId]) }, layers: { oakville: { type: 'FeatureCollection', features: list } as never }, day: 'Weekday', period: 'evening' })
      .flatMap(r => r.branches).map(b => [b.headsign, b.periodText, stopRowHeadway(b, 'evening')]);
    expect(card(features as GeoJSON.Feature[])).toEqual([['Clarkson GO', periodEdgeText({ until: at(21, 23), every: 60 }), null]]);

    // The words only add a time: a stop whose own number is another one keeps it (MBTA SLW at Courthouse, every 12, not "every 27 min from 9:07 PM").
    const other = structuredClone(features) as GeoJSON.Feature[];
    for (const f of other) { const own = (f.properties as unknown as ShapeProperties).stopOwnPeriodHeadways?.['342']; if (own) own.evening = 45; }
    expect(card(other)).toEqual([['Clarkson GO', undefined, 45]]);

    // Within one wait of 11 PM the last bus is no early end, so the card keeps its number, whichever of the row's edges the words came from.
    const lastBusAt = (until: number) => {
      const list = JSON.parse(JSON.stringify(features).replaceAll(`"until":${at(21, 23)}`, `"until":${until}`)) as GeoJSON.Feature[];
      for (const f of list) {
        const p = f.properties as unknown as ShapeProperties;
        if (p.stopHeadways?.['342'] == null) continue;
        p.rowPeriodEdge = { evening: { until, every: 60 } };
        delete p.stretchPeriodEdge;
      }
      return card(list);
    };
    expect(lastBusAt(at(21, 59))).toEqual([['Clarkson GO', periodEdgeText({ until: at(21, 59), every: 60 }), null]]);
    expect(lastBusAt(at(22, 10))).toEqual([['Clarkson GO', undefined, 60]]);

    // Two lines to one destination: the time is one line's, and the other's buses may run after it.
    const twice = [...features, ...structuredClone(features)] as GeoJSON.Feature[];
    expect(card(twice).map(([, words]) => words)).toEqual([undefined]);

    // The row's own later bus at another stop of the same card (CTtransit 255 to Seymour: "until 5:51 PM" with a 6:59 bus across the street).
    const acrossTheStreet = (last: number) => {
      const list = structuredClone(features) as GeoJSON.Feature[];
      for (const f of list) {
        const p = f.properties as unknown as ShapeProperties;
        if (p.stopHeadways?.['342'] == null) continue;
        (p.stopOwnDepartures ??= {}).across = { evening: 1 };
        (p.stopPeriodEdges ??= {}).across = { evening: [last, last, 1] };
      }
      return card(list, ['342', 'across']).map(([, words]) => words);
    };
    expect(acrossTheStreet(at(22, 30))).toEqual([undefined]);
    expect(acrossTheStreet(at(21, 24))).toEqual([undefined]);
    expect(acrossTheStreet(at(21, 20))).toEqual([periodEdgeText({ until: at(21, 23), every: 60 })]);

    // A later bus of the direction that no line on the card shows (NORTA 3 at 1817: "until 8:57 PM" with buses to 10:51 PM).
    const unlisted = (last: number) => {
      const { routeId: id, routeShortName, day, directionId, stopOrder } = features.find(x => (x.properties as unknown as ShapeProperties).stopHeadways?.['342'] != null)!.properties as unknown as ShapeProperties & { routeShortName: string };
      const f = { type: 'Feature', geometry: null, properties: { routeId: id, routeShortName, day, directionId, stopOrder, headsign: 'Clarkson GO via Night', stretchRole: 'variant',
        stopOwnDepartures: { 342: { evening: 3 } }, stopOwnPeriodHeadways: { 342: { evening: 40 } }, stopPeriodEdges: { 342: { evening: [at(19, 30), last, 3] } } } };
      return card([...features, f] as unknown as GeoJSON.Feature[]);
    };
    expect(unlisted(at(22, 30))).toEqual([['Clarkson GO', undefined, 60]]);
    expect(unlisted(at(20, 50))).toEqual([['Clarkson GO', periodEdgeText({ until: at(21, 23), every: 60 }), null]]);
    // The same where the data has no stops for that row, only its trips by the hour (NORTA 3 on Saturdays).
    const noStops = (hour: number) => {
      const { routeId: id, day, directionId } = features.find(x => (x.properties as unknown as ShapeProperties).stopHeadways?.['342'] != null)!.properties as unknown as ShapeProperties;
      const f = { type: 'Feature', geometry: null, properties: { routeId: id, routeShortName: '11', day, directionId, headsign: 'Clarkson GO via Night', stretchRole: 'variant', departuresByHour: { [hour]: 1 } } };
      return card([...features, f] as unknown as GeoJSON.Feature[]);
    };
    expect(noStops(22)).toEqual([['Clarkson GO', undefined, 60]]);
    expect(noStops(8)).toEqual([['Clarkson GO', periodEdgeText({ until: at(21, 23), every: 60 }), null]]);
  }, 120_000);
});
