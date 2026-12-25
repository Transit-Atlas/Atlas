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

  it('a bus parked past its first stop leaves when it moves off, not as it pulls in (#2291)', () => {
    const rows: Array<[number, number]> = [[0, 0], [60, 40], [120, 40], [180, 40], [240, 40], [300, 40], [360, 40], [420, 640]];
    const a = times(rows).at('A');
    near(a.leave, 362.5);
    expect(a.stand).toEqual({ stopId: 'A', start: 60, end: 360 });
    const [first] = tripStopDelays(reports(rows), line, [{ stopId: 'A', dep: 360 }], 0);
    near(first.t, 362.5);
    expect(Math.round(first.delaySec / 60)).toBe(0);
  });

  it('a bus that shuffles forward at its first stop leaves from the last place it stood', () => {
    near(times([[0, 0], [60, 30], [120, 30], [180, 30], [240, 58], [300, 58], [360, 58], [420, 658]]).at('A').leave, 362.5);
  });

  it('a bus still parked past its first stop has not left it (CIV-7262)', () => {
    const parked: Array<[number, number]> = [[0, 0], [60, 40], [120, 40], [180, 40], [240, 40]];
    expect(times(parked).at('A').leave).toBeNull();
    near(times([...parked, [300, 640]]).at('A').leave, 242.5);
  });

  it('one bad position during the wait does not end it (CIV-7262)', () => {
    near(times([[0, 0], [60, 40], [120, 40], [180, 40], [240, 800], [300, 40], [360, 40], [420, 40], [480, 640]]).at('A').leave, 422.5);
  });

  it('a bus that keeps moving, or stands past reach of the first stop, leaves at the 25 m point as before', () => {
    near(times([[0, 0], [60, 600], [120, 1200]]).at('A').leave, 2.5);
    near(times([[0, 0], [60, 100], [120, 100], [180, 100], [240, 700]]).at('A').leave, 15);
  });

  it('standing past any other stop does not change when it left that stop', () => {
    near(times([[0, 0], [60, 600], [120, 1040], [180, 1040], [240, 1040], [300, 1640]]).at('B').leave, 60 + 425 / 440 * 60);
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
      stops: [{ stopId: 'A', along: 0 }, { stopId: 'B', along: 1000 }, { stopId: 'C', along: 2000 }, { stopId: 'D', along: 3000 }, { stopId: 'A', along: 3990 }], // a touch before the line's end, which measures 3,995 m
    };
    const samples = Array.from({ length: 9 }, (_, i) => ({ t: i * 60, ...corner(i * 500) }));
    const run = runStopTimes(projectRun(samples, loop), loop);
    near(run.at('A').arrive, 0);
    near(run.at('A').leave, 3);
    near(run.at('A', { keep: 'last' }).arrive, 479);
    near(run.at('A', { keep: 'last' }).leave, 3); // nothing is seen 25 m past the line's end
  });

  it('too few reports: nothing is timed', () => {
    const run = times([[0, 500]]);
    expect([run.arrivals, run.departures, run.stands]).toEqual([[], [], []]);
    expect(run.at('A')).toMatchObject({ arrive: null, stand: null, leave: null });
    expect(tripStopDelays(reports([[0, 500]]), line, [{ stopId: 'A', dep: 0 }], 0)).toEqual([]);
  });
});
