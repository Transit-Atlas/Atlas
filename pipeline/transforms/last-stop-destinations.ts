import type { GtfsData } from '../../types/gtfs.js';
import { TWO_ENDS_JOINER, cleanHeadsign, isCodeDestination } from '../../shared/cleanHeadsign.js';
import { CALENDAR_DAY_FIELDS_SUNDAY_FIRST } from '../../shared/rules/days.js';
import { readStopTimes } from '../stopTimesView';

/**
 * CIV-2999 (#1846, Ryan 2026-11-26 picked 1: "show each direction's last stop as the destination", RTC first): some feeds
 * give a street and a direction word as the trip headsign, not where the trip goes (RTC Las Vegas: "RED LINE Maryland Pkwy
 * Northbound", "101 Rainbow Southbound"). With the agency's `headsignFromLastStop` set, a headsign that carries a
 * direction word ("Northbound" ... "Westbound") is renamed to the last stop most of its trips end at, tidied to read as a
 * place (lastStopDestination). Only the name changes: the trips grouped under one headsign stay one group, and no two
 * groups are joined (manager, 2026-11-26: Ryan asked for the destination name, not more rows). Other headsigns are left
 * as published. Opt-in per agency: Atlas can't tell a street from a
 * destination by itself (both directions sharing a name matched 617 routes at 176 agencies, most of them loops and real
 * terminals).
 *
 * CIV-3797 (#2100, Ryan 2026-12-03 picked 1: "1 for now"): the same setting also renames a headsign that is a code, not a
 * place ("22", "121": Citilink, Mont-Tremblant, Crawford), by the same last-stop rule (isCodeDestination, the card-text
 * check's own test). When the last stop most of a headsign's trips end at is a code too, or missing, the headsign is kept
 * as published.
 *
 * CIV-5142 (#1528, Ulster KS-SB, KPL-SB, UPL-EB): the no-join guard compares only headsigns that run on a shared day of the
 * week. Ulster's weekday code headsigns ("KS_2025") kept the code because the Saturday-only "Kingston Plaza" headsign had
 * the name, though the two never share a day, so the rename joins nothing (Accuracy first, CIV-2999's no-join kept).
 */
const DIRECTION_WORD = /\b(north|south|east|west)bound\b/i;

/**
 * A stop-position name as a destination: "EB Wellness before Willow" -> "Wellness & Willow", "South Strip Transit Terminal
 * Bay 6" -> "South Strip Transit Terminal". Drops a leading direction code and a trailing bay, and joins "X before/after Y"
 * as "X & Y". Anything else is kept as written ("Harry Reid Intl Airport Zero Level", "LV Blvd at Fremont St Experience").
 */
export function lastStopDestination(stopName: string): string {
  let name = stopName.trim();
  name = name.replace(/^(NB|SB|EB|WB)\s+/i, '');
  name = name.replace(/\s+Bay\s+\d+[A-Z]?$/i, '');
  // CIV-5134 (#1528, UTA 223): a bay in brackets, lettered or numbered: "North Temple Station (Bay B)".
  name = name.replace(/\s*\(Bay\s+[A-Z0-9]{1,3}\)$/i, '');
  name = name.replace(/\s+(before|after)\s+/i, ' & ');
  // CIV-4020 (LADOT): a stop name's notes for riders aren't part of the place: "(Northbound)", "(Arriving)", a trailing
  // "Arrive", a stop code in brackets "(4244)", and the dash left after "Patsaouras Transit Plaza - Bay 3".
  name = name.replace(/\s*\((?:(?:north|south|east|west)bound|arriv(?:e|ing|al)s?)\)/gi, '');
  name = name.replace(/\s+arriv(?:e|ing|al)s?$/i, '');
  name = name.replace(/\s*\(#?\d+\)/g, '');
  name = name.replace(/\s*[-–/]+\s*$/, '');
  return name.trim() || stopName.trim();
}

const EVERY_DAY = (1 << CALENDAR_DAY_FIELDS_SUNDAY_FIRST.length) - 1;

/**
 * CIV-5142: each service's days of the week as bits (Sunday = 1), from its calendar.txt days; added calendar_dates count only
 * for a service with no calendar.txt days (a holiday swap that runs Saturday's service on a Wednesday doesn't make it a
 * weekday service: Ulster's 964); every day when unknown.
 */
function serviceDayMasks(gtfs: GtfsData): (serviceId: string) => number {
  const masks = new Map<string, number>();
  for (const c of gtfs.calendar ?? []) {
    const mask = CALENDAR_DAY_FIELDS_SUNDAY_FIRST.reduce((m, day, i) => (c[day] === '1' ? m | (1 << i) : m), 0);
    masks.set(c.service_id, (masks.get(c.service_id) ?? 0) | mask);
  }
  const fromCalendar = new Set([...masks].filter(([, m]) => m !== 0).map(([id]) => id));
  for (const d of gtfs.calendarDates ?? []) {
    if (d.exception_type !== '1' || !/^\d{8}$/.test(d.date) || fromCalendar.has(d.service_id)) continue;
    const day = new Date(Date.UTC(+d.date.slice(0, 4), +d.date.slice(4, 6) - 1, +d.date.slice(6, 8))).getUTCDay();
    masks.set(d.service_id, (masks.get(d.service_id) ?? 0) | (1 << day));
  }
  return serviceId => masks.get(serviceId) || EVERY_DAY;
}

export function headsignsFromLastStop(gtfs: GtfsData): { gtfs: GtfsData; renamed: number; keptCode: number } {
  const lastStopByTrip = new Map<string, { seq: number; stopId: string }>();
  for (const st of readStopTimes(gtfs)) {
    const seq = parseInt(st.stop_sequence);
    if (Number.isNaN(seq)) continue;
    const current = lastStopByTrip.get(st.trip_id);
    if (!current || seq > current.seq) lastStopByTrip.set(st.trip_id, { seq, stopId: st.stop_id });
  }
  const stopNameById = new Map((gtfs.stops ?? []).map(s => [s.stop_id, s.stop_name]));
  // Rename by headsign, not by trip, so the trips the feed groups under one headsign stay one group (one row): each
  // headsign takes the last stop most of its trips end at. A trip ending elsewhere keeps its group's name.
  // The group is the headsign as Atlas reads it (cleanHeadsign, direction words kept as the pipeline keeps them), so
  // "103 Decatur Northbound" and "103A Decatur Northbound", one row before, stay one row.
  const routeById = new Map((gtfs.routes ?? []).map(r => [r.route_id, r]));
  type TripRef = { route_id: string; direction_id?: string; trip_headsign?: string };
  const readOf = (t: TripRef) => {
    const route = routeById.get(t.route_id);
    return cleanHeadsign(t.trip_headsign ?? '', route?.route_short_name ?? null, route?.route_long_name ?? null, { keepDirection: true });
  };
  const groupKey = (t: TripRef) => `${t.route_id}|${t.direction_id ?? ''}|${(readOf(t) || t.trip_headsign || '').trim().toLowerCase()}`;
  // A headsign this setting renames: a street and a direction word (CIV-2999), or a code (CIV-3797).
  const isTarget = (t: TripRef) => DIRECTION_WORD.test(t.trip_headsign ?? '') || isCodeDestination(readOf(t));
  const endings = new Map<string, Map<string, number>>();
  const tripCount = new Map<string, number>();
  for (const trip of gtfs.trips ?? []) {
    if (!isTarget(trip)) continue;
    const stopName = stopNameById.get(lastStopByTrip.get(trip.trip_id)?.stopId ?? '')?.trim();
    if (!stopName) continue;
    const key = groupKey(trip);
    const counts = endings.get(key) ?? new Map<string, number>();
    const name = lastStopDestination(stopName);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    endings.set(key, counts);
    tripCount.set(key, (tripCount.get(key) ?? 0) + 1);
  }
  // Two headsigns of one route and direction whose trips mostly end at the same stop would merge under one name; the
  // headsign with more trips takes the name and the other keeps the feed's, so no two groups join.
  // CIV-5142: only on a shared day of the week: a weekday group may take a name only a Saturday group has (Ulster KS-SB).
  const nameFor = new Map<string, string>();
  const daysOf = serviceDayMasks(gtfs);
  const taken = new Map<string, number>();
  const addDays = (m: Map<string, number>, key: string, days: number) => m.set(key, (m.get(key) ?? 0) | days);
  for (const t of gtfs.trips ?? []) {
    if (!isTarget(t)) addDays(taken, `${t.route_id}|${t.direction_id ?? ''}|${(t.trip_headsign ?? '').trim().toLowerCase()}`, daysOf(t.service_id));
  }
  const groupDays = new Map<string, number>();
  for (const t of gtfs.trips ?? []) if (isTarget(t)) addDays(groupDays, groupKey(t), daysOf(t.service_id));
  for (const [key, counts] of [...endings].sort((a, b) => (tripCount.get(b[0]) ?? 0) - (tripCount.get(a[0]) ?? 0) || a[0].localeCompare(b[0]))) {
    const name = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    // CIV-3797: a last stop that is itself a code ("Green A" to stop "121") is no better than the headsign; keep it.
    if (isCodeDestination(name)) continue;
    const slot = `${key.split('|').slice(0, 2).join('|')}|${name.toLowerCase()}`;
    const days = groupDays.get(key) ?? EVERY_DAY;
    const sameDay = (s: string) => ((taken.get(s) ?? 0) & days) !== 0;
    if (sameDay(slot)) {
      // CIV-5142 (Ryan, 2026-12-11, "1"): a code headsign whose trips end at two named stops, each with its own same-day row,
      // names both ends (Ulster KPL-NB Saturday "Weekend_K/UPL_2025": "Kingston Plaza / UCAT Golden Hill"). No row is joined.
      const ends = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
      const routeDir = key.split('|').slice(0, 2).join('|');
      const both = ends.length === 2 && isCodeDestination(key.split('|').slice(2).join('|'))
        && ends.every(n => !isCodeDestination(n) && sameDay(`${routeDir}|${n.toLowerCase()}`)) ? ends.join(TWO_ENDS_JOINER) : null;
      const bothSlot = both ? `${routeDir}|${both.toLowerCase()}` : null;
      if (!both || !bothSlot || sameDay(bothSlot)) continue;
      addDays(taken, bothSlot, days);
      nameFor.set(key, both);
      continue;
    }
    addDays(taken, slot, days);
    nameFor.set(key, name);
  }
  let renamed = 0;
  let keptCode = 0;
  const trips = (gtfs.trips ?? []).map(trip => {
    const target = isTarget(trip);
    const name = target ? nameFor.get(groupKey(trip)) : undefined;
    if (!name) {
      if (target && isCodeDestination(readOf(trip))) keptCode++;
      return trip;
    }
    renamed++;
    // The leading route or branch number stays ("106A Centennial Hills / Rancho Southbound" -> "106A Bonneville Transit
    // Center"): the branch steps read it, and the card drops it as it did before.
    const lead = /^(\d+[A-Z]{0,2})\s+/.exec(trip.trip_headsign ?? '')?.[1];
    // CIV-4020 (Ryan picked Keep, 2026-12-06): the feed's headsign stays alongside, so a stop's direction tag
    // ("Southbound", read from headsigns in stopsMeta) survives the rename.
    return { ...trip, trip_headsign: lead ? `${lead} ${name}` : name, feed_headsign: trip.feed_headsign ?? trip.trip_headsign };
  });
  return { gtfs: { ...gtfs, trips }, renamed, keptCode };
}
