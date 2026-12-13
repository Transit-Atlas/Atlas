/**
 * CIV-5258 (Atlas-Internal#1615): Live's stops by the map's stop IDs. The TTC's Live timetable (the surface GTFS whose trip
 * numbers match its vehicle feed) keys stops by its own stop_id and gives the map's stop_id as stop_code (its 9493 is the
 * map's 2174, Dundas St West at McCaul St), so a stop Live named could not be looked up in the schedule tools, and some of
 * its IDs are other stops there. An agency whose Live timetable is the map's own feed keeps stop_id (Hamilton's stop_code
 * is its sign number, not an ID). Config: liveTimetableStopCodes in config/agencies/<slug>.json.
 */
export function mapStopIdOf(stop: Readonly<Record<string, string | undefined>>, timetableStopCodes: boolean): string {
  const code = stop.stop_code?.trim();
  return timetableStopCodes && code ? code : stop.stop_id ?? '';
}

/**
 * CIV-5258: a Live file's stop names as the schedule names them, by stop ID ({stopId, name}, {fromStopId, fromName},
 * {toStopId, toName} at any depth), so one stop has one name across the tools (TTC: Live's "Dundas Station" beside the
 * schedule's "TMU Station"). Only for a file whose IDs are the map's (stopIdsOnMap): an older TTC file's IDs are other stops
 * there. A stop the schedule doesn't have keeps Live's name.
 */
export function withScheduleStopNames<T>(value: T, nameOf: (id: string) => string | undefined): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = walk(x);
    for (const [id, name] of [['stopId', 'name'], ['fromStopId', 'fromName'], ['toStopId', 'toName']] as const) {
      const n = typeof o[id] === 'string' && typeof o[name] === 'string' ? nameOf(o[id] as string) : undefined;
      if (n) o[name] = n;
    }
    return o;
  };
  return walk(value) as T;
}
