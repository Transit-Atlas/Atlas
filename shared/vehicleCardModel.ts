import { delayAmount } from './headwayText';
import { GENERIC_VEHICLE, liveVehicleRowLabel, withToPrefix } from './format';
import { vehicleStatus } from './colors';
import type { LiveVehicle } from './liveTypes';
import type { RouteAnalysisPatterns } from './liveTypes';
import { destinationKind } from './liveGrouping';
import { AT_STOP_LABEL, DIRECTION_LABEL, LEFT_STOP_LABEL, NEXT_STOP_LABEL, ON_TIME_LABEL, SHORT_TURN_LABEL, UPDATED_LABEL, VEHICLE_LABEL, updatedAgoText } from './liveWording';
import { speedText } from './unitText';
import { LIVE_STATUS_LABEL } from './noticeCopy';

/** Schedule status for a vehicle, or '' when the feed gives none (never a "No data" placeholder). */
export function delayLabel(v: Pick<LiveVehicle, 'statusLabel' | 'delayMin'> & { status?: LiveVehicle['status'] }): string {
  if (v.statusLabel) return v.statusLabel;
  const status = vehicleStatus(v);
  if (status === 'no_data') return '';
  if (status === 'early') return `${delayAmount(Math.round(Math.abs(v.delayMin!)))} early`;
  if (status === 'late') return `${delayAmount(Math.round(v.delayMin!))} late`;
  return ON_TIME_LABEL;
}

/** The cloud reader's measured lateness (local-api/live-lateness.ts), as the card reads it. */
export interface MeasuredStatus {
  /** The stop's name as Next stop names stops; null when the stops file has none (no Left row then). */
  stopName: string | null;
  delaySec: number;
  status: 'early' | 'on_time' | 'late';
}

export interface VehicleCardRow {
  label: string;
  value: string;
  /** Set on the schedule row so it takes the same on time / late colour as the list. */
  status?: LiveVehicle['status'];
  /** A small tag beside the value ("Short turn"). */
  tag?: string;
}

/**
 * What the vehicle card shows, from the Live feed's own fields only. A row appears only when the
 * feed gave its value. CIV-2024: the vehicle's number first, its next stop (only while it is on its way to or arriving
 * at a stop the agency's stops file names), and how long ago the feed placed it last (`nowSec` given).
 */
export function vehicleCardRows(
  v: Pick<LiveVehicle, 'headsign' | 'directionId' | 'speedKmh' | 'delayMin' | 'statusLabel' | 'status'> & Partial<Pick<LiveVehicle, 'id' | 'vehicleLabel' | 'nextStop' | 'atStop' | 'tsEpoch'>>,
  directionLabel: string | null | undefined,
  /** Whether this trip is a short turn or a branch (destinationKind); unknown: no tag. */
  tripEnd?: 'shortTurn' | 'branch',
  /** The clock for the Updated row, in seconds; left out, no Updated row. */
  nowSec?: number,
  /**
   * CIV-2033: how late or early the vehicle left its last stop, measured like History (local-api/live-lateness.ts). When
   * given, Status reads it and a Left row names the stop; when not, Status reads the feed's own figure as before.
   */
  measured?: MeasuredStatus | null,
): VehicleCardRow[] {
  const rows: VehicleCardRow[] = [];
  const number = v.id != null ? vehicleCardName({ id: v.id, vehicleLabel: v.vehicleLabel ?? null }, GENERIC_VEHICLE) : null;
  if (number) rows.push({ label: VEHICLE_LABEL, value: number });
  const direction = directionLabel?.trim();
  const destination = v.headsign?.trim();
  // Every car reads "Direction: to Distillery", the line's end for its direction; a short turn adds
  // "Ends at Broadview & Queen" with a "Short turn" tag. Never a compass word (CIV-1043, Ryan's approved wording).
  // A branch (504B to Broadview) runs to its own end, so it reads "Direction: to Broadview", untagged; the tag is
  // only for a trip whose last stop is on its direction's line, never a guess.
  const branch = tripEnd === 'branch' && !!destination;
  if (branch) rows.push({ label: DIRECTION_LABEL, value: withToPrefix(destination) });
  else if (direction) rows.push({ label: DIRECTION_LABEL, value: withToPrefix(direction) });
  if (!branch && destination && destination !== direction) rows.push({ label: 'Ends at', value: destination, ...(direction && tripEnd === 'shortTurn' ? { tag: SHORT_TURN_LABEL } : {}) });
  const nextStop = v.nextStop?.trim();
  if (nextStop) rows.push({ label: v.atStop ? AT_STOP_LABEL : NEXT_STOP_LABEL, value: nextStop });
  if (v.speedKmh != null) rows.push({ label: 'Speed', value: speedText(v.speedKmh) });
  if (measured) {
    const delayMin = measured.delaySec / 60;
    rows.push({ label: LIVE_STATUS_LABEL, value: delayLabel({ delayMin, status: measured.status, statusLabel: null }), status: measured.status });
    if (measured.stopName) rows.push({ label: LEFT_STOP_LABEL, value: measured.stopName });
  } else {
    const schedule = delayLabel(v);
    if (schedule) rows.push({ label: LIVE_STATUS_LABEL, value: schedule, status: v.status });
  }
  if (nowSec != null && v.tsEpoch != null) rows.push({ label: UPDATED_LABEL, value: updatedAgoText(nowSec - v.tsEpoch) });
  return rows;
}

/**
 * The card's rows, less Direction and Ends at until the vehicles have been placed by their trips (ready), so a card
 * opened from a link never shows the nearest-shape guess first (CIV-1068).
 */
export function placedRows(rows: VehicleCardRow[], ready: boolean): VehicleCardRow[] {
  return ready ? rows : rows.filter(row => row.label !== DIRECTION_LABEL && row.label !== 'Ends at');
}

/** "Bus 8123" (or "4412" on a streetcar route, CIV-926) when the feed names the vehicle; null when it would only be a generic "Vehicle N". */
export function vehicleCardName(
  v: Pick<LiveVehicle, 'id' | 'vehicleLabel'>,
  modeWord: string,
): string | null {
  const name = liveVehicleRowLabel({ headsign: null, id: v.id, vehicleLabel: v.vehicleLabel }, 0, modeWord);
  return name.startsWith('Vehicle ') ? null : name;
}

/**
 * Every vehicle row's label: the card's name ("Bus 8123", "4412"), or "Vehicle N" (its place in the
 * list) when the feed gives no usable number. Never the destination, so rows don't mix the two.
 */
export function vehicleRowName(v: Pick<LiveVehicle, 'id' | 'vehicleLabel'>, index: number, modeWord: string): string {
  return vehicleCardName(v, modeWord) ?? liveVehicleRowLabel({ headsign: null, id: v.id, vehicleLabel: v.vehicleLabel }, index, modeWord);
}

/**
 * Whether the card's trip is a short turn or a branch, for its "Ends at" row (CIV-1043): only once the route's
 * analysis has loaded and only for a destination short of the direction's end; otherwise no tag.
 */
export function cardTripEnd(
  headsign: string | null | undefined,
  directionLabel: string | null | undefined,
  analysis: Pick<RouteAnalysisPatterns, 'patterns' | 'stopNames'> | null,
): 'shortTurn' | 'branch' | undefined {
  if (!headsign || !analysis || headsign === directionLabel) return undefined;
  return destinationKind(analysis.patterns, headsign, analysis.stopNames) ?? undefined;
}
