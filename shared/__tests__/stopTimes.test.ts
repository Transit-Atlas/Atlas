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

  it('no report for over 150 s as it leaves: it started no earlier than it was last seen standing there (CIV-7262)', () => {
    const parked: Array<[number, number]> = [[0, 0], [60, 40], [120, 40], [180, 40], [240, 40]];
    near(times([...parked, [390, 640]]).at('A').leave, 240 + 150 * 25 / 600);
    expect(times([...parked, [391, 640]]).at('A').leave).toBe(240);
  });

  it('one bad position during the wait does not end it (CIV-7262)', () => {
    near(times([[0, 0], [60, 40], [120, 40], [180, 40], [240, 800], [300, 40], [360, 40], [420, 40], [480, 640]]).at('A').leave, 422.5);
    // Seen only once back in its place before it drives off, too short to be a wait of its own; and still there: it hasn't left.
    const strayed: Array<[number, number]> = [[0, 0], [60, 40], [120, 40], [180, 40], [240, 800], [300, 40]];
    near(times([...strayed, [360, 640]]).at('A').leave, 302.5);
    expect(times(strayed).at('A').leave).toBeNull();
  });

  it('a stand past the first stop counts from two minutes, as at any stop in Live (Strategy, 2026-12-26)', () => {
    near(times([[0, 0], [60, 40], [119, 40], [179, 40], [239, 640]]).at('A').leave, 60 * 25 / 40);
    near(times([[0, 0], [60, 40], [120, 40], [180, 40], [240, 640]]).at('A').leave, 182.5);
  });

  it('a bus that keeps moving, or stands past reach of the first stop, leaves at the 25 m point as before', () => {
    near(times([[0, 0], [60, 600], [120, 1200]]).at('A').leave, 2.5);
    near(times([[0, 0], [60, 100], [120, 100], [180, 100], [240, 700]]).at('A').leave, 15);
  });

  describe('a pause further on, once it left the first stop (Strategy, 2026-12-25 and 26)', () => {
    // Stood at the stop to 180 s, pulled 45 m on, paused there from 240 to 360 s (a red light, or still waiting), then drove off.
    const paused: Array<[number, number]> = [[0, 0], [60, 0], [120, 0], [180, 0], [240, 45], [300, 45], [360, 45], [420, 645]];
    const startOf = (rows: Array<[number, number]>, dep: number) => tripStopDelays(reports(rows), line, [{ stopId: 'A', dep }], 0)[0].t;
    const left = 180 + 25 / 45 * 60;

    it('stood, left on time, paused: it started when it left the stop, however long the pause', () => {
      near(startOf(paused, 180), left);
      near(startOf([...paused.slice(0, 7), [420, 45], [480, 45], [540, 645]], 180), left);
    });

    it('stood, left early, paused: it still started when it left the stop, however long the pause', () => {
      near(startOf(paused, 330), left);
      near(startOf([...paused.slice(0, 7), [420, 45], [480, 645]], 330), left);
    });

    it('pulled past the stop and waited: it started when it moved off, on time or not', () => {
      const pulledPast: Array<[number, number]> = [[0, 0], [60, 45], [120, 45], [180, 45], [240, 645]];
      for (const dep of [0, 180, 600]) near(startOf(pulledPast, dep), 182.5);
    });

    it('stood at the stop, then stopped again less than 25 m from where it stood: it started when it passed the 25 m point', () => {
      const shifted: Array<[number, number]> = [[0, 10], [60, 10], [120, 10], [180, 10], [240, 34], [300, 34], [360, 34], [420, 34], [480, 634]];
      near(startOf(shifted, 480), 180 + 15 / 24 * 60);
    });

    it('stood at the stop under a minute, two reports in a row: that is still its start', () => {
      near(startOf([[0, 0], [30, 0], [60, 45], [120, 45], [180, 45], [240, 45], [300, 645]], 240), 30 + 25 / 45 * 30);
    });

    it('drove through, came back to the stop and waited there: the time it left it counts', () => {
      const back: Array<[number, number]> = [[0, 0], [60, 50], [120, 0], [180, 0], [240, 0], [300, 0], [360, 600]];
      near(startOf(back, 300), 302.5);
      // Its first stand there doesn't change that, and a pause once it has left for good doesn't either.
      const again: Array<[number, number]> = [[0, 0], [60, 0], [120, 50], [180, 0], [240, 0], [300, 0]];
      near(startOf([...again, [360, 600]], 300), 302.5);
      near(startOf([...again, [360, 45], [420, 45], [480, 45], [540, 645]], 300), 300 + 25 / 45 * 60);
      // Back for one report only, or back after it went out of the stop's reach: the first time it left counts.
      near(startOf([[0, 0], [60, 0], [120, 50], [180, 0], [240, 600]], 300), 90);
      near(startOf([[0, 0], [60, 0], [120, 200], [180, 200], [240, 0], [300, 0], [360, 600]], 300), 67.5);
    });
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
