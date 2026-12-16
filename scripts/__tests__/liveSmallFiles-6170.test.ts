// CIV-6170: with every TTC route analysed, the network page would have downloaded each route's whole file and the live reader kept
// each in memory. Both read small whole-agency files now: these hold the limits, and that nothing is lost in packing.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { LIVE_FILE_LIMITS, LIVE_READER_KEPT_CHARS } from '../../shared/rules/live';
import { packRouteGaps, unpackRouteGaps } from '../../shared/liveGapsFile';
import { packLine, unpackLine } from '../../shared/packedLine';
import { liveNetworkFigures, liveNetworkLines, liveNetworkRoutes } from '../../shared/liveNetworkFile';
import { routeMapModel } from '../../src/apps/live/components/routeMapModel';
import { delayHeatPoints } from '../../src/apps/live/components/delayHeatModel';
import type { LiveV3 } from '../../shared/liveDashboard';
import { cloudLiveFiles } from '../../local-api/liveFiles';
import { STUDIO_LIVE_POINTER } from '../studioLiveRun';
import { liveFileOverLimit } from '../lib/liveFileLimits';

const line: [number, number][] = [[-79.448969, 43.645925], [-79.448889, 43.645755], [-79.447838, 43.642984]];

describe('the limits', () => {
  it('a file over its limit is named with its size, as written or compressed; one within it passes', () => {
    expect(liveFileOverLimit('lines', '[]')).toBeNull();
    expect(liveFileOverLimit('lines', 'a'.repeat(LIVE_FILE_LIMITS.lines.bytes + 1))).toMatch(/over 3000000/);
    const noise = randomBytes(LIVE_FILE_LIMITS.figures.bytes).toString('base64').slice(0, LIVE_FILE_LIMITS.figures.bytes - 1); // nothing to compress
    expect(liveFileOverLimit('figures', noise)).toMatch(/compressed, over 400000/);
  });

  it('what a person downloads stays near a megabyte', () => {
    expect(LIVE_FILE_LIMITS.lines.compressed).toBeLessThanOrEqual(1_200_000);
    expect(LIVE_FILE_LIMITS.figures.compressed).toBeLessThanOrEqual(400_000);
  });

  it('the live reader keeps no more than its cap of the files it has opened, the newest used staying', async () => {
    const size = Math.floor(LIVE_READER_KEPT_CHARS / 3);
    const names = ['a', 'b', 'c', 'd', 'e'].map(n => `ttc-${n}-segments.json`);
    const reads: string[] = [];
    const files = cloudLiveFiles(async key => {
      if (key === STUDIO_LIVE_POINTER) return JSON.stringify({ generatedAt: '', agencies: { ttc: { run: '1', builtAt: '', files: names } } });
      reads.push(key.split('/').at(-1)!);
      return 'x'.repeat(size);
    });
    for (const n of names) await files.read(n);
    await files.read(names[4]);
    expect(reads).toHaveLength(5); // the newest was kept
    await files.read(names[0]);
    expect(reads).toHaveLength(6); // the oldest was let go
  });
});

describe('packing loses nothing', () => {
  it('a line comes back exactly', () => { expect(unpackLine(packLine(line))).toEqual(line); });

  it('trip numbers, timetable gaps and run times come back, for plain numbers and for names', () => {
    const route = (ids: string[]) => ({
      agency: 'ttc', route: '504', generatedAt: '', dates: [], observations: 1, directionLabels: { 0: 'East' }, tripDirections: { 0: ids },
      segments: [{ fromStopId: 's1', toStopId: 's2', fromName: '', toName: '', directionId: 0, coordinates: line, bands: { all: { trips: 9, actualMedianSec: 70 }, midday: { trips: 4, actualMedianSec: 80 } } }],
      headways: [{ stopId: 's1', stopName: '', directionId: 0, coordinates: [], bands: { midday: { scheduledMedianGapSec: 600 } } }],
    }) as unknown as Parameters<typeof packRouteGaps>[0];
    for (const ids of [['50234020', '49298020', '50234120'], ['A-1', 'B-2'], ['7'], []]) {
      const back = unpackRouteGaps(packRouteGaps(route(ids), 'midday'), 'midday');
      expect(new Set(back.tripDirections![0])).toEqual(new Set(ids));
      expect(back.segments[0].coordinates).toEqual(line);
      expect(back.segments[0].bands).toMatchObject({ all: { trips: 9 }, midday: { actualMedianSec: 80 } });
      expect(back.headways![0].bands.midday).toEqual({ scheduledMedianGapSec: 600 });
    }
  });

  it('the network page draws the same lines, figures and delay starts as from the whole file, and no figure before one is asked', () => {
    const stop = (stopId: string, order: number) => ({ stopId, name: `${stopId} St`, directionId: 1, order, n: 50, medianMin: 1, p90Min: 2, lateShare: 0.1 * order, earlyShare: 0, ranked: true, lonLat: line[order] });
    const stretch = (fromStopId: string, toStopId: string) => ({ fromStopId, toStopId, fromName: `${fromStopId} St`, toName: `${toStopId} St`, n: 80, medianAddedMin: 2, addedShare: 1, growShare: 1, medianDelayMin: 3, p10DelayMin: 0, p90DelayMin: 5 });
    const band = { stops: [stop('a', 0), stop('b', 1), stop('c', 2)], buildup: [{ directionId: 1, stretches: [stretch('a', 'b'), stretch('b', 'c')] }], adherence: {} };
    const v3 = {
      schema: 3, window: { days: 1, requestedDays: 1, dates: ['2026-12-14'] }, directionLabels: { 1: 'West' }, bands: { all: band, midday: band },
      swaps: {}, uncertainty: {}, totals: {}, bunching: [{ directionId: 1, bands: { midday: { stops: [{ stopId: 'a', n: 30, badShare: 0.4 }] } } }],
      extraWait: { midday: [{ stopId: 'b', directionId: 1, extraWaitMin: 1.5 }] },
      patterns: { 1: [{ main: true, trips: 10, stops: ['a', 'b', 'c'].map(stopId => ({ stopId, name: `${stopId} St` })) }] },
      segmentLines: { 1: [{ from: 'a', to: 'b', coordinates: line }] },
    } as unknown as LiveV3;
    const routes = new Map([['999', v3]]);
    const lines = liveNetworkLines('test', routes);
    const back = liveNetworkRoutes(lines, 'midday', liveNetworkFigures('test', routes, 'midday'));
    expect(back.size).toBe(1);
    for (const m of ['late', 'runTime', 'bunching', 'extraWait'] as const) expect(routeMapModel(back.get('999')!, 1, 'midday', m).segments).toEqual(routeMapModel(v3, 1, 'midday', m).segments);
    expect(delayHeatPoints(back, 'midday')).toEqual(delayHeatPoints(routes, 'midday'));
    const bare = routeMapModel(liveNetworkRoutes(lines, 'midday', null).get('999')!, 1, 'midday', 'late').segments;
    expect(bare.map(s => s.value)).toEqual([null, null]);
    expect(bare.map(s => s.coordinates)).toEqual(routeMapModel(v3, 1, 'midday', 'late').segments.map(s => s.coordinates));
  });
});
