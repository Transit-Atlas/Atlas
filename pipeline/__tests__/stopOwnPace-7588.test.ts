import { describe, expect, it } from 'vitest';
import { boardingsByStop, slowdownHoldsAt, stampOffPace } from '../stopOwnPace';
import { stopBranchReading } from '../../shared/branchReadings';
import { isOffPace } from '../../shared/stopEdgeWords';
import { periodEdgeText } from '../../shared/periodEdgeWords';
import { noNumberRowLabel } from '../../shared/noticeCopy';
import type { ShapeProperties } from '../../shared/cardTypes';
import type { PieceReadings, PieceTreatment } from '../../shared/pieceReadings';

// CIV-7588: a stop card names a slowdown only where that line's own buses at the stop run it.
const times = (s: string) => s.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
const at = (s: string) => times(s)[0];

const CLAYMONT = times('15:04 15:36 16:07 16:37 17:07 17:35 18:05 18:31');
const CHESTER = times('15:19 15:52 16:21 18:18');
const SEPTA = { until: at('16:58'), every: 17, then: 33 };

describe('whether a stop\'s buses run the slowdown', () => {
  it('SEPTA 113 at 31874: neither Claymont nor Chester runs every 17 min until 4:58 PM', () => {
    expect(slowdownHoldsAt(CLAYMONT, SEPTA)).toBe(false);
    expect(slowdownHoldsAt(CHESTER, SEPTA)).toBe(false);
  });

  it('RFTA at Rubey Park keeps every 15 until 10:50, then every 30 (CIV-6567), though its last bus is at 12:50', () => {
    const buses = times('9:20 9:35 9:50 10:05 10:20 10:35 10:50 11:20 11:50 12:20 12:50');
    expect(slowdownHoldsAt(buses, { until: at('10:50'), every: 15, then: 30 })).toBe(true);
  });

  it('NJ Transit 113 at 16650, weekday evening: a 56-minute wait is not every 30', () => {
    const buses = times('19:05 19:17 19:30 19:43 19:56 20:11 20:26 20:51 21:47');
    expect(slowdownHoldsAt(buses, { until: at('19:56'), every: 13, then: 30 })).toBe(false);
    // The same wait, where the words name it.
    expect(slowdownHoldsAt(buses, { until: at('19:56'), every: 13, then: 30, thenGap: 56 })).toBe(true);
  });

  it('NJ Transit 107 at 39576, weekday 3–7 PM: neither way to New York runs every 13 until 4:40 PM, then every 45', () => {
    const edge = { until: at('16:40'), every: 13, then: 45 };
    expect(slowdownHoldsAt(times('15:20 15:37 15:45 15:52 16:02 16:15 16:50 17:15 18:00 18:09'), edge)).toBe(false);
    expect(slowdownHoldsAt(times('15:30 16:28 18:49'), edge)).toBe(false);
  });

  it('two buses are enough only when their wait is the number (CIV-4873), and a slowdown needs a bus after it', () => {
    const edge = { until: at('10:00'), every: 20, then: 40 };
    expect(slowdownHoldsAt(times('9:40 10:00 10:40 11:20'), edge)).toBe(true);
    expect(slowdownHoldsAt(times('9:48 10:00 10:40 11:20'), edge)).toBe(false);
    expect(slowdownHoldsAt(times('9:20 9:40 10:00'), edge)).toBe(false);
  });
});

describe('the stop card at SEPTA 113\'s 31874', () => {
  const pieceReadings: PieceReadings = { pieces: [{ kind: 'branch', index: 0, stopCount: 1, refStop: 'R', stops: ['31874'], periods: { pmPeak: { t: 'tail', v: 33, ...SEPTA } } }] };
  const stamp = (own: number[] | null, platformsOf = (id: string) => [id], instead: PieceTreatment = { t: 'limited' }, all = [...CLAYMONT, ...CHESTER].sort((a, b) => a - b)) => {
    const row = {
      pieceReadings, stopHeadways: { 31874: 30 }, stretchMeta: { main: { refStop: 'M', edge: { pmPeak: SEPTA } }, tails: [] },
    } as unknown as Parameters<typeof stampOffPace>[0];
    stampOffPace(row, [pieceReadings], own ? new Map([['31874', own]]) : undefined, new Map([['31874', all]]), platformsOf, () => instead);
    return row.stopPeriodEdges?.['31874'];
  };
  const reading = (offPace?: Parameters<typeof stopBranchReading>[3]) => stopBranchReading([{ pieceReadings } as unknown as ShapeProperties], '31874', 'pmPeak', offPace);

  it('leaves the slowdown off a line whose own buses don\'t run it', () => {
    const entry = stamp(CLAYMONT);
    expect(entry?.offPace?.pmPeak).toEqual([SEPTA]);
    expect(reading()?.periodText).toBe(periodEdgeText(SEPTA));
    // No number: the row then counts its own trips here (stopRoutes' applyBranchReadings).
    expect(reading(entry?.offPace?.pmPeak)).toEqual({ periodText: noNumberRowLabel({}), ownTrips: true, leftOut: true });
    expect(isOffPace(entry?.offPace?.pmPeak, periodEdgeText(SEPTA))).toBe(true);
    expect(isOffPace(entry?.offPace?.pmPeak, periodEdgeText({ ...SEPTA, every: 12 }))).toBe(false);
  });

  it('gives the longest wait of the line\'s own buses, from the period\'s start to its end, and of the direction\'s', () => {
    // Claymont's buses are 32 minutes apart at most; a stop with one bus has the whole period, 240.
    expect(stamp(CLAYMONT)?.offPaceWaits?.pmPeak?.[0]).toBe(32);
    expect(stamp(times('18:15'), undefined, undefined, times('15:20 16:00 18:15'))?.offPaceWaits).toEqual({ pmPeak: [240, 135] });
    expect(stamp(times('16:30 17:00'), undefined, undefined, [])?.offPaceWaits).toEqual({ pmPeak: [120, 240] });
  });

  it('writes nothing where the line\'s own buses run it', () => {
    expect(stamp(times('15:01 15:18 15:35 15:52 16:09 16:26 16:42 16:58 17:30 18:03 18:35'))?.offPace).toBeUndefined();
  });

  it('gives the piece\'s number without the slowdown only where the line\'s own buses run it', () => {
    const every30: PieceTreatment = { t: 'reading', v: 30 };
    expect(stamp(CLAYMONT, undefined, every30)?.offPace?.pmPeak).toEqual([{ ...SEPTA, instead: every30 }]);
    expect(stamp(CHESTER, undefined, every30)?.offPace?.pmPeak).toEqual([SEPTA]);
  });

  it('fails a destination with no bus of its own to board here, and leaves a sign no trip carries alone', () => {
    expect(stamp([])?.offPace?.pmPeak).toEqual([SEPTA]);
    expect(stamp(null)?.offPace).toBeUndefined();
  });

  it('checks the Shared stretch line against every bus of the direction, both destinations\' together', () => {
    expect(stamp(CLAYMONT)?.sharedOffPace).toBeUndefined();
    expect(stamp(CLAYMONT, undefined, undefined, CLAYMONT)?.sharedOffPace).toEqual({ pmPeak: 32 });
  });
});

describe('the buses a line counts at a stop', () => {
  const visit = (stopId: string, minutes: number, seq: number, more = {}) => ({ stopId, minutes, seq, ...more });
  it('leaves out a bus that ends its trip there (NJ Transit 113 at 4534), and counts a loop\'s start once', () => {
    const trips = new Map([
      ['through', [visit('A', 600, 1), visit('B', 610, 2), visit('C', 620, 3, { final: true })]],
      ['ends at B', [visit('A', 605, 1), visit('B', 615, 2, { final: true })]],
      ['loop', [visit('A', 630, 1), visit('B', 640, 2), visit('A', 650, 3, { final: true })]],
      ['chained', [visit('A', 660, 1), visit('B', 670, 2, { counted: false })]],
    ]);
    const { all, own } = boardingsByStop(trips, new Map([['through', 'C'], ['ends at B', 'B'], ['loop', 'C'], ['chained', null]]));
    expect(all.get('A')).toEqual([600, 605, 630, 660]);
    expect(all.get('B')).toEqual([610, 640]);
    expect(all.get('C')).toBeUndefined();
    expect(own.get('C')?.get('B')).toEqual([610, 640]);
    expect(own.get('B')?.get('B')).toBeUndefined();
  });
  it('counts one bus that calls at two platforms of a station once, and two buses as two (Strategy, 2026-12-27; the kind of Milton 6 beside stop 00194)', () => {
    const station = (id: string) => (id.startsWith('P') ? 'STN' : id);
    const trips = new Map([
      ['first', [visit('P1', 322, 1), visit('P2', 324, 2), visit('Z', 340, 3, { final: true })]],
      ['second', [visit('P1', 352, 1), visit('P2', 354, 2), visit('Z', 370, 3, { final: true })]],
      ['drops off, then boards', [visit('P1', 380, 1, { counted: false }), visit('P2', 382, 2), visit('Z', 400, 3, { final: true })]],
    ]);
    const { all, own } = boardingsByStop(trips, new Map([['first', 'Z'], ['second', 'Z'], ['drops off, then boards', 'Z']]), station);
    const atStation = (by?: ReadonlyMap<string, number[]>) => ['P1', 'P2'].flatMap(id => by?.get(id) ?? []);
    expect(atStation(all)).toEqual([322, 352, 382]);
    expect(atStation(own.get('Z'))).toEqual([322, 352, 382]);
  });
});
