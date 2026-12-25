/**
 * CIV-6510 (step 1 of CIV-6497, stop_times by column): one read-only way to read stop_times by row index.
 *
 * The pipeline holds stop_times as one object per row, which is most of its memory (TTC: 6.4M rows, about 2.2 GB of
 * a 2.8 GB peak heap). Readers move to this view step by step; once none reads the row objects, the view's backing
 * store becomes columns (CIV-6517) and nothing reading through it changes.
 *
 * Today it is backed by the row array itself. stopTimesOf() keeps one view per array, so code that replaces
 * gtfs.stopTimes with a filtered copy gets a fresh view of the copy.
 */
import type { GtfsStopTime } from '../types/gtfs.js';
import { t2m } from './transit-utils.js';

/** The optional stop_times fields, read as the feed wrote them (undefined when absent). */
export type StopTimeOptionalField = 'stop_headsign' | 'pickup_type' | 'drop_off_type' | 'location_id' | 'shape_dist_traveled';

export interface StopTimesView {
  readonly length: number;
  tripId(i: number): string;
  stopId(i: number): string;
  /** stop_sequence as written (a string, as in the feed). */
  sequenceText(i: number): string;
  /** Number(stop_sequence): NaN when it isn't a number, 0 when blank. */
  sequence(i: number): number;
  arrivalTime(i: number): string;
  departureTime(i: number): string;
  /** t2m of the arrival / departure time: minutes after midnight, null when blank or invalid. */
  arrivalMinutes(i: number): number | null;
  departureMinutes(i: number): number | null;
  field(i: number, name: StopTimeOptionalField): string | undefined;
  /** CIV-6221: the time was blank in the feed and Atlas filled it in. */
  estimated(i: number): boolean;
  /** The row indices of one trip, in file order (empty when the trip has none). */
  rowsOfTrip(tripId: string): readonly number[];
  /** Every trip with rows, in the order each first appears. */
  tripIds(): IterableIterator<string>;
  /**
   * One row as an object, for readers not yet moved to the view. Today it is the feed's own row; once the store is
   * columns (CIV-6517) it is built on each call, so hold it only as long as the read needs it.
   */
  row(i: number): GtfsStopTime;
}

const NO_ROWS: readonly number[] = Object.freeze([]);

class RowBackedStopTimes implements StopTimesView {
  private byTrip: Map<string, number[]> | null = null;
  constructor(private readonly rows: readonly GtfsStopTime[]) {}
  get length(): number { return this.rows.length; }
  tripId(i: number): string { return this.rows[i].trip_id; }
  stopId(i: number): string { return this.rows[i].stop_id; }
  sequenceText(i: number): string { return this.rows[i].stop_sequence; }
  sequence(i: number): number { return Number(this.rows[i].stop_sequence); }
  arrivalTime(i: number): string { return this.rows[i].arrival_time; }
  departureTime(i: number): string { return this.rows[i].departure_time; }
  arrivalMinutes(i: number): number | null { return t2m(this.rows[i].arrival_time); }
  departureMinutes(i: number): number | null { return t2m(this.rows[i].departure_time); }
  field(i: number, name: StopTimeOptionalField): string | undefined { return this.rows[i][name]; }
  estimated(i: number): boolean { return this.rows[i].atlasEstimated === true; }
  rowsOfTrip(tripId: string): readonly number[] {
    return this.tripGroups().get(tripId) ?? NO_ROWS;
  }
  tripIds(): IterableIterator<string> { return this.tripGroups().keys(); }
  row(i: number): GtfsStopTime { return this.rows[i]; }
  private tripGroups(): Map<string, number[]> {
    if (!this.byTrip) {
      const byTrip = new Map<string, number[]>();
      for (let i = 0; i < this.rows.length; i++) {
        const id = this.rows[i].trip_id;
        const list = byTrip.get(id);
        if (list) list.push(i);
        else byTrip.set(id, [i]);
      }
      this.byTrip = byTrip;
    }
    return this.byTrip;
  }
}

/**
 * CIV-6514: each trip's stop_times rows, read through the view: a map from trip id to its rows in file order, with trips
 * in the order they first appear (what the hand-built maps held). Nothing is kept per trip; each get() builds the list
 * from the view's row indices, so it stays small once the view's store is columns.
 */
export class TripStopTimes implements ReadonlyMap<string, GtfsStopTime[]> {
  constructor(private readonly view: StopTimesView) {}
  get size(): number { let n = 0; for (const _ of this.view.tripIds()) n++; return n; }
  has(tripId: string): boolean { return this.view.rowsOfTrip(tripId).length > 0; }
  get(tripId: string): GtfsStopTime[] | undefined {
    const rows = this.view.rowsOfTrip(tripId);
    return rows.length ? rows.map(i => this.view.row(i)) : undefined;
  }
  *keys(): MapIterator<string> { yield* this.view.tripIds(); }
  *values(): MapIterator<GtfsStopTime[]> { for (const id of this.view.tripIds()) yield this.get(id)!; }
  *entries(): MapIterator<[string, GtfsStopTime[]]> { for (const id of this.view.tripIds()) yield [id, this.get(id)!]; }
  [Symbol.iterator](): MapIterator<[string, GtfsStopTime[]]> { return this.entries(); }
  forEach(fn: (rows: GtfsStopTime[], tripId: string, map: ReadonlyMap<string, GtfsStopTime[]>) => void): void {
    for (const [id, rows] of this.entries()) fn(rows, id, this);
  }
}

/**
 * CIV-6512: every stop_times row of a feed, for a loop that reads each row's fields while it is on it. Today it is the
 * row array itself; once the store is columns (CIV-6517) it is one reused cursor, so a loop must never keep the row
 * (push it, store it, return it) past its own iteration: copy the fields it needs instead.
 */
export function readStopTimes<T extends object = GtfsStopTime>(source: { readonly stopTimes?: readonly T[] }): Iterable<Readonly<T>> {
  return source.stopTimes ?? [];
}

const views = new WeakMap<readonly GtfsStopTime[], StopTimesView>();
const EMPTY: readonly GtfsStopTime[] = Object.freeze([]);

/** The view of a feed's stop_times (an empty view when it has none). One view per array, built on first use. */
export function stopTimesOf(gtfs: { stopTimes?: readonly GtfsStopTime[] }): StopTimesView {
  const rows = gtfs.stopTimes ?? EMPTY;
  let view = views.get(rows);
  if (!view) { view = new RowBackedStopTimes(rows); views.set(rows, view); }
  return view;
}
