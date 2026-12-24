/**
 * CIV-6221: a feed that times a stop on one pattern and leaves it blank on another publishes, per clock time, whether that
 * departure is one Atlas worked out: `est` on the period edges, on a stretch's span and on a stop's own first / last
 * departure. Only the blank pattern's times are listed; a feed with every time given publishes none.
 */
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { annotateRowEstimated, type EstimatedDeps } from '../estimatedEdges';
import { extractStopEdges } from '../../shared/stopEdges';

const RUN = new Date('2026-10-21T08:00:00');
const HEADER = 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date';
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;
const STOPS = ['S1', 'S2', 'S3', 'S4', 'S5'];

/**
 * One route, one direction, two patterns to the same destination: 07:00 and 07:30 are blank at S3 (the middle stop, the one the
 * route's figures are read at); every later trip times it. `untimed` false gives the control: every time given.
 */
async function feed(untimed: boolean): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/New_York\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nR,R,Route,3\n');
  zip.file('stops.txt', ['stop_id,stop_name,stop_lat,stop_lon', ...STOPS.map((s, i) => `${s},${s} stop,34.6,${-82.85 + i * 0.01}`)].join('\n') + '\n');
  zip.file('shapes.txt', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...STOPS.map((_, i) => `sh,34.6,${-82.85 + i * 0.01},${i + 1}`)].join('\n') + '\n');
  zip.file('calendar.txt', [HEADER, 'wk,1,1,1,1,1,0,0,20260101,20301231'].join('\n') + '\n');
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
  const times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  // 07:00, 07:30 (blank at S3 when `untimed`), then 08:00 to 20:00 every 30 minutes, all timed.
  const starts = [420, 450, ...Array.from({ length: 25 }, (_, i) => 480 + i * 30)];
  starts.forEach((m, i) => {
    trips.push(`R,wk,T${i},End,0,sh`);
    STOPS.forEach((s, k) => {
      const t = clock(m + k * 10);
      const blank = untimed && i < 2 && s === 'S3';
      times.push(`T${i},${blank ? '' : t},${blank ? '' : t},${s},${k + 1}`);
    });
  });
  zip.file('trips.txt', trips.join('\n') + '\n');
  zip.file('stop_times.txt', times.join('\n') + '\n');
  return zip.generateAsync({ type: 'nodebuffer' });
}

type Props = Record<string, any>;
const rows = (geojson: string): Props[] => JSON.parse(geojson).features.map((f: any) => f.properties).filter((p: Props) => p.stopId == null && p.routeId === 'R' && p.day === 'Weekday');
const run = (untimed: boolean) => feed(untimed).then(buf => processGtfsBuffer(buf, undefined, { preprocess: 'interpolate-untimed-stops' } as never));

describe('per-time estimated flags in the published route rows (CIV-6221)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: RUN }); });
  afterEach(() => { vi.useRealTimers(); });

  it('flags only the first departure at the measuring stop, which is the estimated one; the timed last is not', async () => {
    const p = rows((await run(true)).geojson)[0];
    const span = p.stretchMeta.main.span;
    // S3 departures: 07:20 and 07:50 are worked out (the feed left them blank); the first of the day, 07:20 = 440, is one.
    expect(span.first).toBe(440);
    expect(span.est).toEqual([440]);
    expect(span.last).not.toBe(440);
  });

  it('a feed with every time given publishes no flag anywhere', async () => {
    const result = await run(false);
    expect(result.geojson).not.toContain('"est"');
  });
});

describe('annotateRowEstimated (CIV-6221)', () => {
  // S3 at 07:20 is worked out on one pattern; 08:00 is timed. 09:00 is both a timed and an estimated visit, so it is not flagged.
  const deps: EstimatedDeps = new Map([
    ['R::0::Weekday', new Map([['S3', new Map([[440, true], [480, false], [540, false]])], ['S2', new Map([[430, true], [540, true]])]])],
    ['R::0::Weekday::End', new Map([['S3', new Map([[440, true], [480, false], [540, false]])], ['S2', new Map([[430, true], [540, true]])]])],
  ]);
  const row = () => ({
    stretchRole: 'main',
    stretchMeta: { main: { refStop: 'S3', span: { first: 440, last: 540 }, edge: { amPeak: { from: 440, every: 30 } } }, tails: [] },
    stretchPeriodEdge: { amPeak: { from: 440, every: 30, stretch: 'main' }, midday: { until: 540, every: 30 } },
    rowMeasuringStopEdge: { amPeak: { from: 440, every: 30 }, midday: { until: 540, every: 30 } },
    stopPeriodEdges: { S2: { amPeak: [430, 480, 3], midday: [540, 600, 2], ownEdge: { midday: { until: 600, every: 30 } } } },
  });

  it('lists the estimated clock times among an edge\'s times, and only those', () => {
    const p = row() as Record<string, any>;
    annotateRowEstimated(p, deps, 'R::0::Weekday', 'R::0::Weekday::End');
    expect(p.stretchPeriodEdge.amPeak.est).toEqual([440]);
    expect(p.stretchPeriodEdge.midday.est).toBeUndefined();
    expect(p.rowMeasuringStopEdge.amPeak.est).toEqual([440]);
    expect(p.rowMeasuringStopEdge.midday.est).toBeUndefined();
    expect(p.stretchMeta.main.edge.amPeak.est).toEqual([440]);
    expect(p.stretchMeta.main.span.est).toEqual([440]);
  });

  it('flags a stop\'s own first and last departure where they are estimated, and the stop-edges file carries it', () => {
    const p = row() as Record<string, any>;
    annotateRowEstimated(p, deps, 'R::0::Weekday', 'R::0::Weekday::End');
    expect(p.stopPeriodEdges.S2.est).toEqual({ amPeak: [430], midday: [540] });
    const file = extractStopEdges([{ properties: p }]);
    expect(file.edges.S2).toBeDefined();
  });

  it('CIV-6523: a tail piece over a worked-out time names it in est; a fully timed one names none', () => {
    const piece = (refStop: string, until: number) => ({ kind: 'trunk', index: 0, stopCount: 5, refStop, periods: { midday: { t: 'tail', v: 72, every: 28, until }, amPeak: { t: 'reading', v: 28 } } });
    const p = { pieceReadings: { pieces: [piece('S3', 440), piece('S3', 480), piece('S9', 440)] } } as Record<string, any>;
    annotateRowEstimated(p, deps, 'R::0::Weekday', null);
    expect(p.pieceReadings.pieces[0].periods.midday.est).toEqual([440]);
    expect(p.pieceReadings.pieces[1].periods.midday.est).toBeUndefined();
    expect(p.pieceReadings.pieces[2].periods.midday.est).toBeUndefined();
    expect(p.pieceReadings.pieces[0].periods.amPeak).toEqual({ t: 'reading', v: 28 });
    const clean = { pieceReadings: { pieces: [piece('S3', 480)] } };
    annotateRowEstimated(clean as never, deps, 'R::0::Weekday', null);
    expect(JSON.stringify(clean)).not.toContain('"est"');
  });

  it('writes nothing for a row at stops with no estimated time', () => {
    const p = row() as Record<string, any>;
    annotateRowEstimated(p, new Map([['R::0::Weekday', new Map([['S9', new Map([[1, true]])]])]]), 'R::0::Weekday', null);
    expect(JSON.stringify(p)).not.toContain('"est"');
  });
});
