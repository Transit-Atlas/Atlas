import { delayAmount } from './headwayText';
import { GENERIC_VEHICLE, liveVehicleRowLabel, withToPrefix } from './format';
import { vehicleStatus } from './colors';
import type { LiveVehicle } from './liveTypes';
import type { RouteAnalysisPatterns } from './liveTypes';
import type { StopPattern } from './livePatterns';
import { destinationKind } from './liveGrouping';
import { AT_STOP_LABEL, DIRECTION_LABEL, LEFT_STOP_LABEL, NEXT_STOP_LABEL, ON_TIME_LABEL, SHORT_TURN_LABEL, UPDATED_LABEL, VEHICLE_LABEL, updatedAgoText } from './liveWording';
import { speedText } from './unitText';
import { tidyStopName } from './liveStopName';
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
  /** The stop's name as Next stop names it where the map and timetable agree, else the timetable's own; null when the timetable has none (no Left row then). */
  stopName: string | null;
  /** CIV-6092: the last stop passed's id, when the reader sends one, so its row opens the stop's card like a map click. */
  stopId?: string;
  delaySec: number;
  status: 'early' | 'on_time' | 'late';
  /** CIV-5300: every timetabled stop of the trip it left, in order, each with its status by the same rule (live-lateness). */
  stops?: Array<{ stopId: string; name: string; delaySec: number; status: 'early' | 'on_time' | 'late' }>;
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

/** CIV-5299: one stop on the vehicle card's stop strip: a stop the trip left (with its status) or the stop it comes to next. */
export interface VehicleCardStop {
  name: string;
  /** CIV-6092: the timetable's stop id for a stop the trip left, when the reader sends one; the next stop has none (matched in the card as the pattern stop after the last left one). */
  stopId?: string;
  /** "3 min late", "On time": the same words as Status. Null on the next stop. */
  value: string | null;
  status: MeasuredStatus['status'] | null;
  next?: boolean;
  /** The next stop's own label ("Next stop" or "At"). */
  label?: string;
}

export interface VehicleCardLayout {
  /** "Bus 2367": the header's first word. */
  vehicle: string | null;
  /** "to Hamilton" (the Direction row's value), beside the vehicle. */
  direction: VehicleCardRow | null;
  /** The Status row: on the header's right, in its status colour. */
  status: VehicleCardRow | null;
  /** "Ends at", with its Short turn tag, under the header. */
  endsAt: VehicleCardRow | null;
  /** The stops the trip left, oldest first, then the next stop. */
  stops: VehicleCardStop[];
  /** "Speed 24 km/h", "Updated 20 s ago": small print. */
  smallPrint: string[];
}

/**
 * CIV-5299 ("But 1": smooth changes): a stable key per strip stop, its name and which time that name comes on the trip, so
 * a stop keeps its row when it turns from the next stop into one it left, and only stops new to the strip slide in.
 */
export function vehicleStopKeys(stops: readonly Pick<VehicleCardStop, 'name'>[]): string[] {
  const seen = new Map<string, number>();
  return stops.map(st => {
    const n = seen.get(st.name) ?? 0;
    seen.set(st.name, n + 1);
    return `${st.name}#${n}`;
  });
}

/**
 * CIV-5299 (Ryan: "should this be improved at all bc right now its just a list", picked 1): the vehicle card laid out as
 * a header (vehicle, direction, status), a stop strip from the trip's earlier stops to the next one (CIV-5300: each left
 * stop with its own status), and speed and update time as small print. Built from vehicleCardRows, so every word and
 * figure is the rows' own.
 */
export function vehicleCardLayout(rows: readonly VehicleCardRow[], measured: MeasuredStatus | null | undefined): VehicleCardLayout {
  const row = (label: string) => rows.find(r => r.label === label) ?? null;
  const nextRow = row(NEXT_STOP_LABEL) ?? row(AT_STOP_LABEL);
  const left: VehicleCardStop[] = measured?.stops?.length
    ? measured.stops.map(st => ({ name: tidyStopName(st.name), stopId: st.stopId, value: delayLabel({ delayMin: st.delaySec / 60, status: st.status, statusLabel: null }), status: st.status }))
    : measured?.stopName ? [{ name: tidyStopName(measured.stopName), stopId: measured.stopId, value: delayLabel({ delayMin: measured.delaySec / 60, status: measured.status, statusLabel: null }), status: measured.status }] : [];
  // The stop it is at is its next stop, never also a left one.
  // Every name in the feed's capitals reads in normal case, as Live's other stop names do (tidyStopName, CIV-935).
  const nextName = nextRow ? tidyStopName(nextRow.value) : null;
  const stops = [...left.filter(st => !(nextName && st.name === nextName && nextRow?.label === AT_STOP_LABEL)), ...(nextRow && nextName ? [{ name: nextName, value: null, status: null, next: true, label: nextRow.label }] : [])];
  const speed = row('Speed');
  const updated = row(UPDATED_LABEL);
  return {
    vehicle: row(VEHICLE_LABEL)?.value ?? null,
    direction: row(DIRECTION_LABEL),
    status: row(LIVE_STATUS_LABEL),
    endsAt: row('Ends at'),
    stops,
    smallPrint: [speed, updated].filter((r): r is VehicleCardRow => r != null).map(r => `${r.label} ${r.value}`),
  };
}

/**
 * CIV-6092: a route's stops by direction as its map lines list them, for a stop the analysis doesn't hold: it keeps the
 * recent weeks' main patterns only (the 504 on its Queen St West detour, with cars back on King St West).
 */
export function mapStopPatterns(fc: GeoJSON.FeatureCollection | undefined, routeShortName: string): Record<string, StopPattern[]> {
  const out: Record<string, StopPattern[]> = {};
  const lines = (fc?.features ?? []).filter(f => f.properties?.routeShortName === routeShortName && f.properties.stopOrder && f.properties.directionId != null);
  if (!lines.length) return out;
  const names = new Map((fc?.features ?? []).filter(f => f.geometry.type === 'Point' && f.properties?.stopId != null).map(f => [String(f.properties!.stopId), String(f.properties!.stopName ?? '')]));
  for (const f of lines) {
    const stops = (f.properties!.stopOrder as string[]).flatMap(id => (names.get(id) ? [{ stopId: id, name: names.get(id)! }] : []));
    (out[String(f.properties!.directionId)] ??= []).push({ stops });
  }
  return out;
}

/**
 * CIV-6092: the analysis's and the map lines' stops together, by the map's direction (the vehicle's own numbering). The two
 * number directions differently (TTC: the map's 0 is east, the analysis's 0 is west), so each analysis direction joins the
 * map direction it shares the most stops with; with no clear one it is keyed apart, so no vehicle's direction claims it.
 * With no map lines the analysis's own numbers stand.
 */
export function stopPatternsByMapDirection(analysis: Readonly<Record<string, StopPattern[]>> | undefined, onMap: Readonly<Record<string, StopPattern[]>>): Record<string, StopPattern[]> {
  const out: Record<string, StopPattern[]> = Object.fromEntries(Object.entries(onMap).map(([dir, ps]) => [dir, [...ps]]));
  const idsByDir = Object.entries(onMap).map(([dir, ps]) => [dir, new Set(ps.flatMap(p => p.stops.map(s => s.stopId)))] as const);
  for (const [dir, ps] of Object.entries(analysis ?? {})) {
    const ids = [...new Set(ps.flatMap(p => p.stops.map(s => s.stopId)))];
    const ranked = idsByDir.map(([d, set]) => [d, ids.filter(id => set.has(id)).length] as const).sort((a, b) => b[1] - a[1]);
    const clear = ranked[0]?.[1] > (ranked[1]?.[1] ?? 0);
    (out[!ranked.length ? dir : clear ? ranked[0][0] : `analysis ${dir}`] ??= []).push(...ps);
  }
  return out;
}

/**
 * CIV-6092: the id of the stop a card's Next stop names, as the pattern stop after the last stop the trip left.
 * Matching by name alone fails on a loop, where one direction serves a name twice under different ids (TTC's 511
 * serves "Exhibition Loop" twice): the stop after the last left one is the one the vehicle comes to, whichever
 * visit it is. With no stop left yet it is a pattern's first stop. Matched by the last left stop's id when the
 * reader sends one, else by its tidied name, and only when every match is the same stop; otherwise null, so the
 * card's next stop stays plain text rather than opening the wrong stop.
 */
export function nextStopIdAfter(
  patterns: readonly StopPattern[] | undefined,
  left: readonly Pick<VehicleCardStop, 'name' | 'stopId'>[],
  nextName: string,
): string | null {
  if (!patterns?.length || !nextName) return null;
  const wanted = tidyStopName(nextName);
  const last = left[left.length - 1];
  const collect = (byId: boolean): Set<string> => {
    const found = new Set<string>();
    for (const pattern of patterns) {
      const stops = pattern.stops;
      if (!last) {
        if (stops[0] && tidyStopName(stops[0].name) === wanted) found.add(stops[0].stopId);
        continue;
      }
      for (let i = 0; i + 1 < stops.length; i++) {
        // By id, its name must agree too: the TTC's live timetable numbers stops its own way (CIV-6092).
        const atLast = tidyStopName(stops[i].name) === tidyStopName(last.name) && (!byId || stops[i].stopId === last.stopId);
        if (atLast && tidyStopName(stops[i + 1].name) === wanted) found.add(stops[i + 1].stopId);
      }
    }
    return found;
  };
  const byId = last?.stopId ? collect(true) : new Set<string>();
  const found = byId.size ? byId : collect(false);
  return found.size === 1 ? [...found][0] : null;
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
