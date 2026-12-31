import { describe, expect, it } from 'vitest';
import { ownEdgesAtStop } from '../stretchPeriods';
import { lateStartOf, slowStartHoldsAt, stampOffPace, wordedRow } from '../stopOwnPace';
import { stopBranchReading } from '../../shared/branchReadings';
import { PERIOD_MINUTES } from '../../shared/rules/periods';
import { isOffPace, lateStartInstead } from '../../shared/stopEdgeWords';
import { periodEdgeText } from '../../shared/periodEdgeWords';
import { noNumberRowLabel } from '../../shared/noticeCopy';
import { stopRouteLineHeadway, stopRowHeadway, type StopBranch } from '../../shared/stopRowFigures';
import type { ShapeProperties } from '../../shared/cardTypes';
import type { PeriodEdge } from '../../shared/periodEdge';
import type { PieceReadings, PieceTreatment } from '../../shared/pieceReadings';

// CIV-7605: a stop card names a slow start only where that line's own buses at the stop run it.
const times = (s: string) => s.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
const at = (s: string) => times(s)[0];

// NJ Transit, weekday 3 to 7 PM, every bus of the direction at the stop.
const NJT_113 = { from: at('18:03'), every: 10, before: 36 };
const AT_16555 = times('15:29 16:33 17:16 17:56 18:17 18:27 18:42 18:49');
const NJT_107 = { from: at('16:18'), every: 22, before: 28 };
const AT_2149 = times('15:15 15:50 16:10 16:30 16:50 17:10 17:30 17:50 18:04 18:19 18:38 18:53');

describe('whether a stop\'s buses run the slow start', () => {
  it('NJ Transit 113 at 16555: a 64-minute wait is not every 36', () => {
    expect(slowStartHoldsAt(AT_16555, NJT_113)).toBe(false);
  });
  it('NJ Transit 107 at 2149: 35 minutes is over every 28 with its grace, and every 35 would be true', () => {
    expect(slowStartHoldsAt(AT_2149, NJT_107)).toBe(false);
    expect(slowStartHoldsAt(AT_2149, { ...NJT_107, before: 35 })).toBe(true);
  });
  it('fails the faster part on one wait too long', () => {
    const edge = { from: at('16:00'), every: 10, before: 30 };
    expect(slowStartHoldsAt(times('15:00 15:30 16:00 16:10 16:20 16:30'), edge)).toBe(true);
    expect(slowStartHoldsAt(times('15:00 15:30 16:00 16:10 16:26 16:36'), edge)).toBe(false);
  });
  it('needs a bus before it, and one near the time it names', () => {
    const edge = { from: at('16:00'), every: 10, before: 30 };
    expect(slowStartHoldsAt(times('16:00 16:10 16:20 16:30'), edge)).toBe(false);
    expect(slowStartHoldsAt(times('15:45 16:15 16:25 16:35'), edge)).toBe(true);
    expect(slowStartHoldsAt(times('15:46 16:16 16:26 16:36'), edge)).toBe(false);
  });
  it('counts the wait into the faster part', () => {
    expect(slowStartHoldsAt(times('14:30 15:00 16:00 16:10 16:20'), { from: at('16:00'), every: 10, before: 30 })).toBe(false);
  });
  it('two buses are enough only when their wait is the number (CIV-4873)', () => {
    const edge = { from: at('18:00'), every: 20, before: 40 };
    expect(slowStartHoldsAt(times('16:40 17:20 18:00 18:21'), edge)).toBe(true);
    expect(slowStartHoldsAt(times('16:40 17:20 18:00 18:12'), edge)).toBe(false);
    expect(slowStartHoldsAt(times('16:40 17:20 18:00'), edge)).toBe(false);
  });
});

describe('the marks and the card', () => {
  const EDGE = { from: at('16:00'), every: 10, before: 30 };
  const pieceReadings: PieceReadings = { pieces: [{ kind: 'branch', index: 0, stopCount: 1, refStop: 'R', stops: ['S'], periods: { pmPeak: { t: 'tail', v: 30, ...EDGE } } }] };
  const OWN = times('15:00 15:30 16:00 16:30 17:00 17:30 18:00 18:30'), OTHER = times('16:10 16:20 16:40 16:50 17:10 17:20 17:40 17:50 18:10 18:20 18:40 18:50');
  const BOTH = [...OWN, ...OTHER].sort((a, b) => a - b);
  const stamp = (own: number[], instead: PieceTreatment, all = BOTH) => {
    const row = { pieceReadings, stopHeadways: { S: 30 }, stretchMeta: { main: { refStop: 'M', edge: { pmPeak: EDGE } }, tails: [] } } as unknown as Parameters<typeof stampOffPace>[0];
    stampOffPace(row, [pieceReadings], new Map([['S', own]]), new Map([['S', all]]), id => [id], () => instead);
    return row.stopPeriodEdges?.S;
  };
  const reading = (offPace?: Parameters<typeof stopBranchReading>[3]) => stopBranchReading([{ pieceReadings } as unknown as ShapeProperties], 'S', 'pmPeak', offPace);

  it('leaves it off the line of a destination whose own buses keep one pace, and keeps it on the Shared stretch line', () => {
    const entry = stamp(OWN, { t: 'limited' });
    expect(entry?.offPace?.pmPeak).toEqual([EDGE]);
    expect(entry?.sharedOffPace).toBeUndefined();
    expect(reading()?.periodText).toBe(periodEdgeText(EDGE));
    expect(reading(entry?.offPace?.pmPeak)).toEqual({ periodText: noNumberRowLabel({}), ownTrips: true, leftOut: true });
    expect(isOffPace(entry?.offPace?.pmPeak, periodEdgeText(EDGE))).toBe(true);
    expect(isOffPace(entry?.offPace?.pmPeak, periodEdgeText({ ...EDGE, before: 25 }))).toBe(false);
  });
  it('gives the number the line\'s own buses keep instead, never the slow start again', () => {
    expect(stamp(OWN, { t: 'reading', v: 30 })?.offPace?.pmPeak).toEqual([{ ...EDGE, instead: { t: 'reading', v: 30 } }]);
    // Buses only from 4 PM on: no slower part, so the line says when they start.
    const late = times('16:00 16:10 16:20 16:30 16:40 16:50 17:00 17:10 17:20 17:30 17:40 17:50 18:00 18:10 18:20 18:30 18:40 18:50');
    expect(stamp(late, { t: 'tail', v: 30, ...EDGE })?.offPace?.pmPeak).toEqual([{ ...EDGE, instead: { t: 'tail', v: 60, every: 10, from: at('16:00') }, late: true }]);
  });
  it('saves that none of the line\'s own buses leave there (CTA 146 at 2355, weekday PM peak)', () => {
    expect(stamp([], { t: 'limited' })?.offPaceTrips).toEqual({ pmPeak: [0, 0, 0] });
  });
  it('writes nothing where both run it, and marks the Shared stretch line where the direction doesn\'t', () => {
    expect(stamp(BOTH, { t: 'limited' })).toBeUndefined();
    expect(stamp(BOTH, { t: 'limited' }, OWN)?.sharedOffPace).toEqual({ pmPeak: 30 });
    // NJ Transit 199 at 26063: every 12 to 14 minutes, but only from 4:58. The wait from 3 PM is the longest, so the number goes.
    expect(stamp(BOTH, { t: 'limited' }, times('16:58 17:12 17:26 17:40 17:53 18:05 18:17 18:25 18:35 18:45 18:56'))?.sharedOffPace).toEqual({ pmPeak: 118 });
  });
});

describe('the direction\'s trips where its Shared stretch line fails (NJ Transit 113 at 16650, weekday PM peak)', () => {
  const edge = { from: at('18:03'), every: 10, before: 36 };
  const north = '15:15 16:18', parkway = '17:43 18:03 18:28 18:35', plainfield = '17:03 18:13 18:51';
  const trips = (bySign: Record<string, string>, { all = Object.values(bySign).join(' '), period = 'pmPeak' as 'pmPeak' | 'late', platforms = ['S'], linesOf = (sign: string) => [sign] } = {}) => {
    const row = { stopHeadways: { S: 30 }, stretchMeta: { main: { refStop: 'M', edge: { [period]: edge } }, tails: [] } } as unknown as Parameters<typeof stampOffPace>[0];
    const own = new Map(Object.entries(bySign).map(([sign, t]) => [sign, new Map([[platforms[platforms.length - 1], times(t)]])]));
    stampOffPace(row, [], undefined, new Map([[platforms[platforms.length - 1], times(all)]]), () => platforms, () => null, { own, linesOf });
    return row.stopPeriodEdges?.S?.sharedTrips?.[period];
  };
  it('counts every bus, and names each destination with one here', () => {
    expect(trips({ North: north, Parkway: parkway, Plainfield: plainfield, Other: '20:00' })).toEqual({ at: [at('15:15'), at('18:51'), 9], signs: ['North', 'Parkway', 'Plainfield'] });
  });
  it('counts two buses in one minute as two, one with no sign as its own, and a station\'s other platform', () => {
    expect(trips({ North: '15:15 15:15 19:00', Parkway: '14:59 16:40' }, { all: '14:59 15:15 15:15 16:40 17:30 19:00', platforms: ['S', 'S2'] })).toEqual({ at: [at('15:15'), at('17:30'), 4], signs: ['', 'North', 'Parkway'] });
  });
  it('uses the signs on the card\'s lines, not the ones the count is kept under', () => {
    expect(trips({ North: '15:15 16:18' }, { linesOf: () => ['North from A', 'North from B'] })?.signs).toEqual(['North from A', 'North from B']);
  });
  it('counts a night\'s buses past midnight', () => {
    expect(trips({ North: '0:10 1:50 2:00 23:05' }, { period: 'late' })).toEqual({ at: [at('23:05'), at('25:50'), 3], signs: ['North'] });
  });
  it('writes none where the line holds', () => {
    expect(trips({ North: '15:00 15:35 16:10 16:45 17:20 17:55 18:03 18:13 18:23 18:33 18:43 18:53' })).toBeUndefined();
  });
});

describe('a first bus that comes late (Strategy, 2026-12-26: never the number alone)', () => {
  // "every 64 min, then every 21 from 5:52 PM", with the first bus at 5:43 PM.
  const EDGE = { from: at('17:52'), every: 21, before: 64 };
  const pieceReadings: PieceReadings = { pieces: [{ kind: 'branch', index: 0, stopCount: 1, refStop: 'R', stops: ['S'], periods: { pmPeak: { t: 'tail', v: 64, ...EDGE } } }] };
  const entry = (own: string, { branch = true, instead = null as PieceTreatment | null, edge = EDGE as PeriodEdge } = {}) => {
    const buses = times(own), row = { ...(branch ? {} : { rowPeriodEdge: { pmPeak: edge } }), stopHeadways: { S: 30 }, stretchMeta: { main: { refStop: 'M', edge: { pmPeak: edge } }, tails: [] } } as unknown as Parameters<typeof stampOffPace>[0];
    stampOffPace(row, branch ? [pieceReadings] : [], new Map([['S', buses]]), new Map([['S', buses]]), id => [id], () => instead);
    return row.stopPeriodEdges?.S;
  };
  const LATE = '17:43 18:04 18:25 18:46';

  it('gives the number its buses keep, with its own start time', () => {
    const off = entry(LATE)?.offPace?.pmPeak;
    expect(off).toEqual([{ ...EDGE, instead: { t: 'tail', v: 163, every: 21, from: at('17:43') }, late: true }]);
    expect(stopBranchReading([{ pieceReadings } as unknown as ShapeProperties], 'S', 'pmPeak', off)).toEqual({ periodText: 'every 21 min from 5:43 PM', leftOut: true });
    expect(lateStartInstead(off, [undefined, periodEdgeText(EDGE)])).toMatchObject({ from: at('17:43'), every: 21 });
  });
  it('names the time and number the shared late-start test gives', () => {
    expect(ownEdgesAtStop(times(LATE)).pmPeak).toEqual({ from: at('17:43'), every: 21 });
  });
  it('names the longest wait after the first bus, rounded up (CIV-4372), and none where the waits differ', () => {
    const { start, end } = PERIOD_MINUTES.pmPeak;
    expect(lateStartOf(times('17:43 18:03 18:23 18:47'), start, end)).toEqual({ edge: { from: at('17:43'), every: 24 } });
    expect(lateStartOf([1063, 1083, 1103.5, 1127.2], start, end)).toEqual({ edge: { from: 1063, every: 24 } });
    expect(lateStartOf(times('17:43 17:53 18:03 18:43'), start, end)).toEqual({ edge: null });
    expect(lateStartOf(times('17:43 18:03'), start, end)).toEqual({ edge: null });
    expect(lateStartOf(times('15:20 15:40 16:00'), start, end)).toBeNull();
  });
  it('never takes a number that doesn\'t say the buses start late', () => {
    expect(entry(LATE, { instead: { t: 'reading', v: 21 } })?.offPace?.pmPeak?.[0].instead).toMatchObject({ t: 'tail', from: at('17:43') });
    expect(entry(LATE, { instead: { t: 'reading', v: 163 } })?.offPace?.pmPeak?.[0]).toMatchObject({ instead: { t: 'reading', v: 163 } });
  });
  it('gives its trips where no number holds, on a branch line and on any other', () => {
    for (const branch of [true, false]) {
      const off = entry('17:43 17:55 18:40', { branch })?.offPace?.pmPeak;
      expect(off).toEqual([{ ...EDGE, late: true }]);
      expect(lateStartInstead(off, [periodEdgeText(EDGE)])).toBe('trips');
      if (branch) expect(stopBranchReading([{ pieceReadings } as unknown as ShapeProperties], 'S', 'pmPeak', off)).toMatchObject({ ownTrips: true, startsLate: true });
    }
  });
  it('leaves a true slow start alone, and one whose first bus comes within its grace', () => {
    const edge = { from: at('16:40'), every: 10, before: 40 };
    const rest = ' 16:40 16:50 17:00 17:10 17:20 17:30 17:40 17:50 18:00 18:10 18:20 18:30 18:40 18:50';
    expect(entry('15:20 16:00' + rest, { branch: false, edge })).toBeUndefined();
    expect(entry('15:46 16:00' + rest, { branch: false, edge })).toBeUndefined();
    // 3 PM to 3:47 PM is over every 40 with its grace.
    expect(entry('15:47 16:00' + rest, { branch: false, edge })?.offPace?.pmPeak?.[0].late).toBe(true);
  });
  it('gives one bus as its trip', () => {
    expect(entry('17:43')?.offPace?.pmPeak).toEqual([{ ...EDGE, late: true }]);
  });
  it('saves the line\'s own first and last bus where its words go, and only where the period doesn\'t have the same saved (NJ Transit 2 at 43622)', () => {
    const edge = { from: at('17:10'), every: 39, before: 60 }, buses = times('15:30 16:30 17:00 17:40 18:10');
    expect(entry('15:30 16:30 17:00 17:40 18:10', { branch: false, edge })?.offPaceTrips).toEqual({ pmPeak: [at('15:30'), at('18:10'), 5] });
    const row = { rowPeriodEdge: { pmPeak: edge }, stopHeadways: { S: 30 }, stopPeriodEdges: { S: { pmPeak: [at('15:30'), at('18:10'), 5] } } } as unknown as Parameters<typeof stampOffPace>[0];
    stampOffPace(row, [], new Map([['S', buses]]), new Map([['S', buses]]), id => [id], () => null);
    expect(row.stopPeriodEdges?.S).toMatchObject({ pmPeak: [at('15:30'), at('18:10'), 5], offPace: { pmPeak: [edge] } });
    expect(row.stopPeriodEdges?.S?.offPaceTrips).toBeUndefined();
    const other = { ...row, stopPeriodEdges: { S: { pmPeak: [at('15:30'), at('18:10'), 6] } } } as unknown as typeof row;
    stampOffPace(other, [], new Map([['S', buses]]), new Map([['S', buses]]), id => [id], () => null);
    expect(other.stopPeriodEdges?.S?.offPaceTrips).toEqual({ pmPeak: [at('15:30'), at('18:10'), 5] });
  });
  it('leaves words that name their early buses alone', () => {
    const edge = { from: at('17:00'), every: 10, before: 25, early: times('16:15 16:40') };
    expect(periodEdgeText(edge)).toMatch(/^At 4:15 PM and 4:40 PM, then/);
    expect(entry('16:15 16:40 17:00 17:10 17:20 17:30 17:40 17:50 18:00 18:10 18:20 18:30 18:40 18:50', { branch: false, edge })).toBeUndefined();
  });
  it('reads the edges as the card words them, the day\'s first bus named (MTA Maryland Light RailLink, Sunday midday)', () => {
    // The timetable of the week of December 28. The line reads "At 10:13 AM, then every 15 min from 10:43 AM".
    const edge = { from: at('10:43'), every: 15, before: 30 };
    const s7013 = times('10:06 10:36 10:44 10:51 11:06 11:14 11:21 11:36 11:44 11:51 12:06 12:14 12:21 12:36 12:44 12:51 13:06 13:14 13:21 13:36 13:44 13:51 14:06 14:14 14:21 14:36 14:44 14:51');
    const s7008 = times('10:40 10:55 11:10 11:25 11:40 11:55 12:10 12:25 12:40 12:55 13:10 13:25 13:40 13:55 14:10 14:25 14:40 14:55');
    const row = () => ({ stopHeadways: { S: 30 }, stretchMeta: { main: { refStop: 'M', edge: { midday: edge }, span: { first: at('10:13'), last: at('21:28') } }, tails: [] } }) as unknown as Parameters<typeof stampOffPace>[0];
    const shared = (r: ReturnType<typeof row>, trains: number[]) => { stampOffPace(r, [], new Map([['S', trains]]), new Map([['S', trains]]), id => [id], () => null); return r.stopPeriodEdges?.S?.sharedOffPace?.midday; };
    expect(shared(row(), s7013)).toBe(at('10:06') - at('9:00'));
    const plain = row(), worded = wordedRow(plain);
    expect(shared(worded, s7013)).toBeUndefined();
    expect(plain).toEqual(row());
    // North of there the first train is the 10:40, so no train comes before the faster part.
    expect(shared(wordedRow(row()), s7008)).toBe(at('10:40') - at('9:00'));
  });
  it('says when they start where only the number would promise earlier buses', () => {
    const edge = { from: at('16:00'), every: 10, before: 60 };
    const off = entry('16:00 16:10 16:20 16:30 16:40 16:50 17:00 17:10 17:20 17:30 17:40 17:50 18:00 18:10 18:20 18:30 18:40 18:50', { branch: false, edge })?.offPace?.pmPeak;
    expect(off).toMatchObject([{ late: true, instead: { every: 10, from: at('16:00') } }]);
  });
  it('counts the time before the first bus against the Shared stretch line\'s number too', () => {
    expect(entry(LATE)?.sharedOffPace).toEqual({ pmPeak: 163 });
  });
});

describe('the Shared stretch line beside rows that lost their number', () => {
  const service = (every: number) => ({ value: every, byPeriod: { evening: every } });
  const row = (more: Record<string, unknown>) => ({ rKey: '72', headsign: 'a', directionId: 0, service: service(17), rowHeadway: null, ownTripsAtStop: true, ...more }) as unknown as StopBranch;

  it('TriMet 72 at 7918, weekday evening: stays, as the direction comes every 17 and neither destination has a number', () => {
    const lombard = row({ headsign: 'b', periodText: 'every 30 min from 8:20 PM' });
    expect(stopRowHeadway(row({ numberLeftOut: 30 }), 'evening')).toBeNull();
    expect(stopRouteLineHeadway([lombard, row({ numberLeftOut: 30 })], 'evening')).toBe(17);
    expect(stopRouteLineHeadway([lombard, row({})], 'evening')).toBeNull();
  });
  it('goes where a wait of the direction doesn\'t fit it, or a row had as good a number', () => {
    expect(stopRouteLineHeadway([row({ numberLeftOut: 30, paceLeftOut: [55, 40] })], 'evening')).toBeNull();
    expect(stopRouteLineHeadway([row({ numberLeftOut: 17 })], 'evening')).toBeNull();
  });
});
