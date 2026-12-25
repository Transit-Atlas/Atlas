/** CIV-7262: today's arrive, stand and leave answers, pinned before the trip-start fix changes one of them. */
import { describe, expect, it } from 'vitest';
import { arrivedAt, runStopTimes } from '../stopTimes';
import { tripStopDelays } from '../stopDelay';
import { projectRun, type Pattern } from '../segmentDelay';
import { buildShape } from '../shapeProjection';

const LAT = 43.65;
const lonAt = (m: number) => -79.4 + m / 80_500;
const line: Pattern = {
  id: 'line', directionId: 0, shape: buildShape([[lonAt(0), LAT], [lonAt(3000), LAT]]),
  stops: [{ stopId: 'A', along: 0 }, { stopId: 'B', along: 1000 }, { stopId: 'C', along: 2000 }],
};
const reports = (rows: Array<[number, number]>) => rows.map(([t, m]) => ({ t, lat: LAT, lon: lonAt(m) }));
const times = (rows: Array<[number, number]>) => runStopTimes(projectRun(reports(rows), line), line);
const near = (value: number | null, expected: number) => expect(Math.abs(value! - expected)).toBeLessThan(1);

describe('runStopTimes', () => {
  it('a normal stop: arrive at its point, leave 25 m past it, no stand', () => {
    const b = times([[0, 0], [60, 600], [120, 1200], [180, 1800]]).at('B');
    near(b.arrive, 100);
    near(b.leave, 102.5);
    expect(b.stand).toBeNull();
  });

  it('a bus parked past its first stop leaves, today, as it pulls in', () => {
    const rows: Array<[number, number]> = [[0, 0], [60, 40], [120, 40], [180, 40], [240, 40], [300, 40], [360, 40], [420, 640]];
    const a = times(rows).at('A');
    near(a.leave, 37.5);
    expect(a.stand).toEqual({ stopId: 'A', start: 60, end: 360 });
    const [first] = tripStopDelays(reports(rows), line, [{ stopId: 'A', dep: 360 }], 0);
    near(first.t, 37.5);
  });

  it('a bus standing at a stop mid-route: the crossing comes when it moves off; arrivedAt reads the stand', () => {
    const run = times([[0, 0], [60, 600], [120, 990], [180, 990], [240, 990], [300, 990], [360, 1600]]);
    const b = run.at('B');
    near(b.arrive, 301);
    near(b.leave, 303.4);
    expect(b.stand).toEqual({ stopId: 'B', start: 120, end: 300 });
    expect(arrivedAt(run.stands, 'B', 0, b.arrive!)).toBe(120);
    expect(run.at('B', { after: 121 }).stand).toBeNull();
  });

  it("a loop's first and last stop: the first pass by default, the last on asking", () => {
    // A square loop, 1 km a side, that ends at its first stop.
    const corner = (m: number) => {
      const [x, y] = m <= 1000 ? [m, 0] : m <= 2000 ? [1000, m - 1000] : m <= 3000 ? [3000 - m, 1000] : [0, 4000 - m];
      return { lat: LAT + y / 111_320, lon: lonAt(x) };
    };
    const loop: Pattern = {
      id: 'loop', directionId: 0, shape: buildShape([0, 1000, 2000, 3000, 4000].map(m => [corner(m).lon, corner(m).lat] as [number, number])),
      stops: [{ stopId: 'A', along: 0 }, { stopId: 'B', along: 1000 }, { stopId: 'C', along: 2000 }, { stopId: 'D', along: 3000 }, { stopId: 'A', along: 4000 }],
    };
    const samples = Array.from({ length: 9 }, (_, i) => ({ t: i * 60, ...corner(i * 500) }));
    const run = runStopTimes(projectRun(samples, loop), loop);
    near(run.at('A').arrive, 0);
    near(run.at('A').leave, 3);
    near(run.at('A', { keep: 'last' }).arrive, 480);
    near(run.at('A', { keep: 'last' }).leave, 3); // nothing is seen 25 m past the line's end
  });

  it('too few reports: nothing is timed', () => {
    const run = times([[0, 500]]);
    expect([run.arrivals, run.departures, run.stands]).toEqual([[], [], []]);
    expect(run.at('A')).toMatchObject({ arrive: null, stand: null, leave: null });
    expect(tripStopDelays(reports([[0, 500]]), line, [{ stopId: 'A', dep: 0 }], 0)).toEqual([]);
  });
});
