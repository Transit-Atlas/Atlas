import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds';
import { stopPeriodEdges } from '../stopDeparturesToward';
import { ownEdgesAtStop } from '../stretchPeriods';
import { rowOwnEdgeTextAtStop } from '../../shared/stopEdgeWords';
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
    const card = (list: GeoJSON.Feature[]) => buildStopRoutes({ siblingIdsByAgency: { oakville: new Set(['342']) }, routesByAgency: { oakville: new Set([routeId]) }, layers: { oakville: { type: 'FeatureCollection', features: list } as never }, day: 'Weekday', period: 'evening' })
      .flatMap(r => r.branches).map(b => [b.headsign, b.periodText, stopRowHeadway(b, 'evening')]);
    expect(card(features as GeoJSON.Feature[])).toEqual([['Clarkson GO', periodEdgeText({ until: at(21, 23), every: 60 }), null]]);

    // The words only add a time: a stop whose own number is another one keeps it (MBTA SLW at Courthouse, every 12, not "every 27 min from 9:07 PM").
    const other = structuredClone(features) as GeoJSON.Feature[];
    for (const f of other) { const own = (f.properties as unknown as ShapeProperties).stopOwnPeriodHeadways?.['342']; if (own) own.evening = 45; }
    expect(card(other)).toEqual([['Clarkson GO', undefined, 45]]);

    // Two lines to one destination: the time is one line's, and the other's buses may run after it.
    const twice = [...features, ...structuredClone(features)] as GeoJSON.Feature[];
    expect(card(twice).map(([, words]) => words)).toEqual([undefined]);
  }, 120_000);
});
