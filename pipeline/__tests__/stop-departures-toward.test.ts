import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { createStopDeparturesToward } from '../stopDeparturesToward';
import { periodHeadwayInWindow } from '../headway-utils';
import { buildStopRoutes, stopRowHeadway } from '../../shared/stopRoutes';

// CIV-3852 option 2: the stop card's destination rows read the departures that go to their destination.
type Visit = { stopId: string; minutes: number; seq: number; final?: boolean };
// A trip is its stops in order, departing the first stop at `start` and each next stop 2 minutes later.
const trip = (stops: string[], start: number): Visit[] => stops.map((stopId, i) => ({ stopId, minutes: start + i * 2, seq: i + 1, ...(i === stops.length - 1 ? { final: true } : {}) }));

describe('stopDeparturesToward: which trips count for a row', () => {
  // Every trip passes stop B; "North" trips end at D, "Mid" trips end at C, "Far" trips go on past D to E, "Also North" ends at D too.
  const trips: Array<[string, string, Visit[]]> = [
    ['t1', 'North', trip(['A', 'B', 'C', 'D'], 600)],
    ['t2', 'North', trip(['A', 'B', 'C', 'D'], 640)],
    ['t3', 'Also North', trip(['A', 'B', 'D'], 620)], // another name, same end stop: the same destination
    ['t4', 'Mid', trip(['A', 'B', 'C'], 610)], // a short turn: out
    ['t5', 'Far', trip(['A', 'B', 'C', 'D', 'E'], 630)], // passes D on its way elsewhere: not a North trip
  ];
  const visits = new Map([['g', new Map(trips.map(([id, , v]) => [id, v]))]]);
  const heads = new Map([['g', new Map(trips.map(([id, h]) => [id, h]))]]);
  const toward = createStopDeparturesToward(visits as never, heads, () => 1);

  it('pools the headsign\'s own trips and trips of another headsign that end at the same stop, never a trip that only passes it or a short turn', () => {
    const out = toward('g', 'North', ['B'], {});
    expect(out?.B?.midday).toBe(periodHeadwayInWindow([600, 620, 640], 'midday'));
    expect(out?.B?.midday).not.toBe(periodHeadwayInWindow([600, 610, 620, 630, 640], 'midday'));
  });

  it('a trip that passes the row\'s end stop and goes on (LA Metro 78 Terminal 28 trips past Grand / Venice) is not pooled into that stop\'s row', () => {
    const out = toward('g', 'Mid', ['B'], {});
    expect(out?.B?.midday).toBe(periodHeadwayInWindow([610], 'midday') ?? undefined);
  });
});

// LA Metro 78 and 108, real feed 20270401 (shapes thinned), read on 2026-12-06.
async function fixtureZip(): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', 'lacmta-78-108-toward');
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('LA Metro 78 and 108 stop rows (CIV-3852 option 2)', () => {
  let fc: GeoJSON.FeatureCollection;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-06T12:00:00') });
    fc = JSON.parse((await processGtfsBuffer(await fixtureZip(), undefined, { slug: 'lacmta' })).geojson);
  }, 120_000);
  afterAll(() => {
    vi.useRealTimers();
  });

  const featuresOf = (route: string, day: string, dir: number) => fc.features.filter(f => {
    const p = f.properties as Record<string, unknown>;
    return p.routeShortName === route && p.day === day && p.directionId === dir && p.stopId == null;
  });
  const rows = (stopId: string, day: string, period: 'amPeak' | 'evening') => {
    const routes = new Set(fc.features.filter(f => (f.properties as { stopHeadways?: Record<string, number> }).stopHeadways?.[stopId] != null).map(f => (f.properties as { routeId: string }).routeId));
    const out = buildStopRoutes({ siblingIdsByAgency: { lacmta: new Set([stopId]) }, routesByAgency: { lacmta: routes }, layers: { lacmta: fc }, day, period });
    return out.flatMap(r => r.branches.map(b => ({ route: r.shortName, headsign: b.headsign, every: stopRowHeadway(b, period) })));
  };

  // The GTFS has 9 Passons trips at 1639 on Sunday morning (6:13, 6:33, 6:53, 7:13, 7:34, 7:54, 8:11, 8:26, 8:58): about every 20.
  it.each(['1639', '7983'])('108 toward Passons / Slauson at stop %s, Sunday AM peak, reads about every 20, not 43', stop => {
    const row = rows(stop, 'Sunday', 'amPeak').find(r => r.route === '108' && r.headsign === 'Passons / Slauson');
    expect(row?.every).toBeGreaterThanOrEqual(17);
    expect(row?.every).toBeLessThanOrEqual(23);
  });

  // Weekday evening at Grand / Pico (10802): 5 Terminal 28 buses (19:02, 19:18, 19:35, 19:54, 20:40) and 3 Grand / Venice (20:15, 21:12, 21:32).
  it('78 at Grand / Pico: the Terminal 28 row never pools the Grand / Venice trips, nor the Grand / Venice row the Terminal 28 ones', () => {
    const t28 = [1142, 1158, 1175, 1194, 1240];
    const venice = [1215, 1272, 1292];
    const field = (headsign: string) => featuresOf('78', 'Weekday', 1).find(f => (f.properties as { headsign?: string }).headsign === headsign)?.properties as { stopPeriodDeparturesToward?: Record<string, { evening?: number }> };
    expect(field('Terminal 28 - East Lot').stopPeriodDeparturesToward?.['10802']?.evening).toBe(periodHeadwayInWindow(t28, 'evening'));
    expect(field('Terminal 28 - East Lot').stopPeriodDeparturesToward?.['10802']?.evening).not.toBe(periodHeadwayInWindow([...t28, ...venice].sort((a, b) => a - b), 'evening'));
    // Together all eight go to Grand / Venice's stop list, but only its own three are its trips.
    const veniceValue = field('Grand / Venice').stopPeriodDeparturesToward?.['10802']?.evening;
    expect(veniceValue === undefined || veniceValue === periodHeadwayInWindow(venice, 'evening')).toBe(true);
  });
});
