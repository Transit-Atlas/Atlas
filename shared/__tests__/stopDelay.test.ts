import { describe, expect, it } from 'vitest';
import { adherenceByDayKind, adherenceReport, delayBuildup, firstDepartures, lastStopDelay, MAX_STOP_DELAY_SEC, stopDelayStats, stopDepartureDelays, type RunDelays, type ScheduledStopTime } from '../stopDelay';
import { isWeekendDate, LIVE_BANDS } from '../rules/periods';
import { bandForHour } from '../segmentDelay';
import { LIVE_MIN_SAMPLE } from '../rules/live';
import { buildShape } from '../shapeProjection';
import type { Pattern } from '../segmentDelay';
import { delayStatus, EARLY_AT_OR_BELOW_MIN, LATE_ABOVE_MIN } from '../liveDelayStatus';
import { onTimeWindow } from '../rules/live';
import { onTimeWindowText } from '../liveWording';
import { reliabilityDefinitionText } from '../liveReliability';

/** A run on direction 0 through stops A, B, C, D with the given delays in minutes. */
const run = (date: string, delays: number[], hour = 8, directionId = 0): RunDelays => ({
  date, directionId, tripId: `${date}-${delays.join('_')}`,
  stops: delays.map((m, i) => ({ stopId: 'ABCD'[i], t: 0, hour, delaySec: Math.round(m * 60) })),
});

describe('on-time thresholds (shared with the map)', () => {
  it('uses -1.5 (inclusive) and more than +5.5 minutes', () => {
    expect([EARLY_AT_OR_BELOW_MIN, LATE_ABOVE_MIN]).toEqual([-1.5, 5.5]);
    // CIV-1812 item 7: "more than 5½ min" late, so exactly 5.5 is on time.
    expect([delayStatus(5.5), delayStatus(5.51), delayStatus(-1.5)]).toEqual(['on_time', 'late', 'early']);
    expect([-2, -1.5, -1.4, 0, 5.4, 5.5, 9].map(m => delayStatus(m))).toEqual(['early', 'early', 'on_time', 'on_time', 'on_time', 'on_time', 'late']);
  });

  it("CIV-2222, #1765: an agency's own published window (TTC 30 s early to 5 min late); others keep Atlas's", () => {
    const ttc = onTimeWindow('ttc');
    expect(ttc).toEqual({ earlyAtOrBelowMin: -0.5, lateAboveMin: 5, earlyStrict: true, published: true });
    // ">30 s early or >5 min late" (Ryan's pick, 2026-11-28): exactly 30 s early and exactly 5 min late are on time.
    expect([-0.6, -0.5, -0.4, 5, 5.1].map(m => delayStatus(m, ttc))).toEqual(['early', 'on_time', 'on_time', 'on_time', 'late']);
    expect(onTimeWindowText(ttc)).toBe('>30 s early or >5 min late');
    expect(reliabilityDefinitionText('ttc').early).toBe('More than 30 seconds before the scheduled time.');
    expect(onTimeWindow('kingston')).toEqual({ earlyAtOrBelowMin: EARLY_AT_OR_BELOW_MIN, lateAboveMin: LATE_ABOVE_MIN, published: false });
    const runs = [run('2026-10-01', [5.2, 0, -1.2, 1])];
    expect(adherenceReport(runs, { window: ttc }).overall).toMatchObject({ late: 1, early: 1, onTime: 2 });
    expect(adherenceReport(runs).overall).toMatchObject({ late: 0, early: 0, onTime: 4 });
  });
});

describe('adherenceReport (B1)', () => {
  it('counts every stop passage and splits by hour, date and direction', () => {
    const runs = [run('2026-10-01', [0, 1, 6, 7], 8), run('2026-10-02', [-2, 0, 0, 0], 17), run('2026-10-02', [0, 0, 0, 0], 17, 1)];
    const r = adherenceReport(runs);
    expect(r.overall).toMatchObject({ n: 12, early: 1, late: 2, onTime: 9 });
    expect(r.overall.lateShare).toBeCloseTo(2 / 12);
    expect(r.overall.notLateShare).toBeCloseTo(10 / 12);
    expect(r.byHour.map(h => [h.hour, h.n, h.late])).toEqual([[8, 4, 2], [17, 8, 0]]);
    expect(r.byDate.map(d => [d.date, d.n])).toEqual([['2026-10-01', 4], ['2026-10-02', 8]]);
    expect(r.byDirection['0'].n).toBe(8);
    expect(r.byDirection['1'].n).toBe(4);
  });
});

describe('adherenceByDayKind and the Live bands (the weekly report split)', () => {
  it('keeps the whole day and all six periods, in order', () => {
    expect(LIVE_BANDS).toEqual(['all', 'amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight']);
    expect([7, 10, 16, 20, 23, 3].map(h => bandForHour(h))).toEqual(['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight']);
  });

  it('puts Monday counts under weekday and Saturday and Sunday counts under weekend', () => {
    // 2026-10-05 is a Monday, 2026-10-03 a Saturday and 2026-10-04 a Sunday.
    const runs = [run('2026-10-05', [6, 0, 0, 0]), run('2026-10-03', [0, 0, 0, 0]), run('2026-10-04', [-2, 0, 0, 0])];
    const s = adherenceByDayKind(runs);
    expect(s.all.overall).toMatchObject({ n: 12, late: 1, early: 1 });
    expect(s.weekday.overall).toMatchObject({ n: 4, late: 1, early: 0 });
    expect(s.weekend.overall).toMatchObject({ n: 8, late: 0, early: 1 });
    expect(isWeekendDate('2026-10-03')).toBe(true);
    expect(isWeekendDate('2026-10-04')).toBe(true);
    expect(isWeekendDate('2026-10-05')).toBe(false);
  });

  it('passes tripStartsOnly through, as the report headline uses it', () => {
    const starts = (date: string, m: number): RunDelays => ({
      date, directionId: 0, tripId: date,
      stops: [
        { stopId: 'A', t: 0, hour: 8, delaySec: m * 60, tripStart: true },
        { stopId: 'B', t: 60, hour: 8, delaySec: 0 },
      ],
    });
    const s = adherenceByDayKind([starts('2026-10-05', 6), starts('2026-10-03', 0)], { tripStartsOnly: true });
    expect(s.all.overall).toMatchObject({ n: 2, late: 1 });
    expect(s.weekday.overall).toMatchObject({ n: 1, late: 1 });
    expect(s.weekend.overall).toMatchObject({ n: 1, late: 0 });
  });
});

describe('stopDelayStats (B2)', () => {
  it('gives median and 90th percentile per stop, and ranks only stops with enough runs', () => {
    const many = Array.from({ length: LIVE_MIN_SAMPLE }, (_, i) => run('2026-10-01', [0, i % 10, 0, 0]));
    const few = [run('2026-10-02', [0, 20, 0, 0])];
    const stats = stopDelayStats([...many, ...few]);
    const b = stats.find(s => s.stopId === 'B')!;
    expect(b.n).toBe(LIVE_MIN_SAMPLE + 1);
    expect(b.ranked).toBe(true);
    expect(b.p90Min).toBe(9);
    const d = stats.find(s => s.stopId === 'D')!;
    expect(d.medianMin).toBe(0);
    const lone = stopDelayStats(few).find(s => s.stopId === 'B')!;
    expect(lone.ranked).toBe(false);
  });
});

describe('delayBuildup (B3)', () => {
  const order = new Map([[0, ['A', 'B', 'C', 'D']]]);

  it('finds the first stretch that adds more than a minute in at least half of the runs', () => {
    // 40 runs: on time at A and B, +3 min added between B and C, nothing after.
    const runs = Array.from({ length: 40 }, () => run('2026-10-01', [0, 0.5, 3.5, 3.5]));
    const [d] = delayBuildup(runs, order);
    expect(d.start).toMatchObject({ fromStopId: 'B', toStopId: 'C', n: 40, addedShare: 1 });
    expect(d.start!.medianAddedMin).toBeCloseTo(3);
    expect(d.biggest).toMatchObject({ fromStopId: 'B', toStopId: 'C' });
    expect(d.stretches.map(s => s.medianAddedMin)).toEqual([0.5, 3, 0]);
  });

  it('says there is no start when no stretch adds delay in half the runs, and ignores stretches with too few runs', () => {
    const quiet = Array.from({ length: 40 }, () => run('2026-10-01', [0, 0.2, 0.4, 0.6]));
    expect(delayBuildup(quiet, order)[0].start).toBeNull();
    const fewBig = [run('2026-10-01', [0, 5, 10, 15])];
    const [d] = delayBuildup(fewBig, order);
    expect(d.start).toBeNull();
    expect(d.biggest).toBeNull();
    expect(d.stretches).toHaveLength(3);
  });

  it('reports the delay already there at the first stop (late departures), only when there are enough runs', () => {
    const late = Array.from({ length: 35 }, () => run('2026-10-01', [4, 4, 4, 4]));
    expect(delayBuildup(late, order)[0].startingDelayMin).toBe(4);
    expect(delayBuildup(late.slice(0, 5), order)[0].startingDelayMin).toBeNull();
  });

  it('never names a stretch that touches a terminal: the run into the end loop is layover, not delay (501 eastbound)', () => {
    // +7 min added only on the last stretch, C to D, where D is the end loop.
    const runs = Array.from({ length: 40 }, () => run('2026-10-01', [0, 0.2, 0.4, 7.4]));
    const [d] = delayBuildup(runs, order, undefined, stop => stop === 'D');
    expect(d.forms).toBeNull();
    expect(d.start).toBeNull();
    expect(d.biggest?.toStopId).not.toBe('D');
    expect(d.stretches).toHaveLength(3);
    // The terminal stretch is drawn but flagged, and left out of the climb: this route does not build up delay.
    expect(d.stretches[2].terminal).toBe(true);
    expect(d.climbMin).toBeCloseTo(0.4);
    expect(d.kind).toBe('none');
  });

  it('counts only runs seen at both stops of a stretch', () => {
    const full = Array.from({ length: 31 }, () => run('2026-10-01', [0, 2, 2, 2]));
    const partial: RunDelays = { date: '2026-10-01', directionId: 0, tripId: 'x', stops: [{ stopId: 'C', t: 0, hour: 8, delaySec: 600 }, { stopId: 'D', t: 0, hour: 8, delaySec: 700 }] };
    const [d] = delayBuildup([...full, partial], order);
    expect(d.stretches.find(s => s.fromStopId === 'A')!.n).toBe(31);
    expect(d.stretches.find(s => s.fromStopId === 'C')!.n).toBe(32);
  });
});

describe('adherenceReport timepoints', () => {
  it('counts only timepoint stops when asked', () => {
    const mk = (delays: Array<[number, boolean]>): RunDelays => ({ date: '2026-10-01', directionId: 0, tripId: 't', stops: delays.map(([m, tp], i) => ({ stopId: 'ABCD'[i], t: 0, hour: 8, delaySec: m * 60, timepoint: tp })) });
    const runs = [mk([[-3, false], [0, true], [-3, false], [6, true]])];
    expect(adherenceReport(runs).overall).toMatchObject({ n: 4, early: 2, late: 1 });
    expect(adherenceReport(runs, { timepointsOnly: true }).overall).toMatchObject({ n: 2, early: 0, onTime: 1, late: 1 });
  });
});

describe('last-stop lateness (shared by History and Live, CIV-2033)', () => {
  // A straight east-west line along latitude 43.65, ~0.0124 deg lon per km; stops every 1 km.
  const LAT = 43.65;
  const lonAt = (m: number) => -79.4 + m / 80_500;
  const pattern: Pattern = {
    id: 's', directionId: 0, shape: buildShape([[lonAt(0), LAT], [lonAt(3000), LAT]]),
    stops: [{ stopId: 'A', along: 0 }, { stopId: 'B', along: 1000 }, { stopId: 'C', along: 2000 }, { stopId: 'D', along: 3000 }],
  };
  const base = 1_000_000;
  // Timetable: leaves A at 0, B at 120 s, C at 240 s, D at 360 s; B and D are timepoints.
  const times: ScheduledStopTime[] = [
    { stopId: 'A', dep: 0 }, { stopId: 'B', dep: 120, tp: true }, { stopId: 'C', dep: 240 }, { stopId: 'D', dep: 360, tp: true },
  ];

  it('keeps only the first departure from each stop', () => {
    const deps = [{ stopId: 'A', t: 1 }, { stopId: 'B', t: 2 }, { stopId: 'A', t: 3 }];
    expect(firstDepartures(deps).map(p => p.t)).toEqual([1, 2]);
  });

  it('measures each stop as departure time minus the timetable, marking trip start and timepoints', () => {
    const rows = stopDepartureDelays([{ stopId: 'A', t: base + 30 }, { stopId: 'B', t: base + 60 }, { stopId: 'X', t: base + 90 }], times, base);
    expect(rows.map(r => [r.p.stopId, r.delaySec, r.tripStart, r.timepoint])).toEqual([['A', 30, true, false], ['B', -60, false, true]]);
  });

  it('gives the lateness at the last stop the vehicle left', () => {
    // 10 m/s from A at base + 60: leaves C (2025 m) at base + 262.5, against 240 in the timetable.
    const samples = Array.from({ length: 6 }, (_, i) => ({ t: base + 60 + i * 50, lat: LAT, lon: lonAt(i * 500) }));
    const last = lastStopDelay(samples, pattern, times, base);
    expect(last?.stopId).toBe('C');
    expect(last!.delaySec).toBeCloseTo(22.5, 0);
  });

  it('gives nothing with under two positions, no timetable, or only implausible delays', () => {
    const one = [{ t: base, lat: LAT, lon: lonAt(0) }];
    expect(lastStopDelay(one, pattern, times, base)).toBeNull();
    const two = [{ t: base, lat: LAT, lon: lonAt(0) }, { t: base + 100, lat: LAT, lon: lonAt(1100) }];
    expect(lastStopDelay(two, pattern, [], base)).toBeNull();
    expect(lastStopDelay(two, pattern, times, base - 2 * MAX_STOP_DELAY_SEC)).toBeNull();
  });
});
