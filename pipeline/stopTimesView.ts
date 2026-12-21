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
    return this.byTrip.get(tripId) ?? NO_ROWS;
  }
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
