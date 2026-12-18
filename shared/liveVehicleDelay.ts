/** GTFS HH:MM:SS (may exceed 24h) → seconds from service-day midnight. */
export function gtfsTimeToSec(t: string): number {
  const [hh, mm, ss = '0'] = t.split(':');
  return Number(hh) * 3600 + Number(mm) * 60 + Number(ss);
}

const partsFormats = new Map<string, Intl.DateTimeFormat>();
function partsFormat(timeZone: string): Intl.DateTimeFormat {
  let f = partsFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    partsFormats.set(timeZone, f);
  }
  return f;
}

/** The wall-clock parts an instant reads in `timeZone`, from Intl (no runtime-zone guesswork). The one local-clock reader: every caller in the tree reads an agency's local time through here. */
export function localParts(epochSec: number, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const p = Object.fromEntries(partsFormat(timeZone).formatToParts(new Date(epochSec * 1000)).map(x => [x.type, x.value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour) % 24, minute: Number(p.minute), second: Number(p.second) };
}

export interface LocalWallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second?: number;
}

/**
 * Epoch seconds for a wall-clock time in `timeZone`, read from Intl parts: guess the instant, read it back in
 * the zone, and shift by the difference until it reads as asked. A wall time in the spring-forward gap reads as
 * the first moment after the gap; one repeated in fall reads as its first pass. No offset is ever carried from
 * another moment, which is what an hour-out midnight did on clock-change days (the offset at the instant asked
 * about is not the offset at the hour wanted).
 */
export function epochSecOfLocalWallTime(wall: LocalWallTime, timeZone: string): number {
  const targetMs = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second ?? 0);
  let guessMs = targetMs;
  const seen = new Set<number>();
  for (let i = 0; i < 6; i++) {
    const p = localParts(guessMs / 1000, timeZone);
    const readBackMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const correctedMs = targetMs - (readBackMs - guessMs);
    if (correctedMs === guessMs) return correctedMs / 1000;
    if (seen.has(correctedMs)) return Math.max(correctedMs, guessMs) / 1000;
    seen.add(guessMs);
    guessMs = correctedMs;
  }
  return guessMs / 1000;
}

/** GTFS times count from noon minus 12 hours on the service date, so the service day starts there. */
function serviceDayAnchorEpochSec(year: number, month: number, day: number, timeZone: string): number {
  return epochSecOfLocalWallTime({ year, month, day, hour: 12, minute: 0 }, timeZone) - 12 * 3600;
}

/**
 * The GTFS service-day start (noon minus 12 hours) for the local calendar day containing `epochSec`, in
 * `timeZone`. Noon is never in a clock-change gap, so this is exact on the two change days too; on every
 * other day it is wall midnight, to the second.
 */
export function serviceDayStartEpoch(epochSec: number, timeZone: string): number {
  const p = localParts(epochSec, timeZone);
  return serviceDayAnchorEpochSec(p.year, p.month, p.day, timeZone);
}

/**
 * The service-day start before the one given by `startSec`: the calendar day before that day's noon, not an
 * elapsed hour before the start (on fall-back morning the start sits at 1 AM, and an hour earlier is still
 * the same local date).
 */
export function previousServiceDayStartEpoch(startSec: number, timeZone: string): number {
  const noon = localParts(startSec + 12 * 3600, timeZone);
  const prev = new Date(Date.UTC(noon.year, noon.month - 1, noon.day - 1));
  return serviceDayAnchorEpochSec(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate(), timeZone);
}

type StopTimeEvent = { time?: string | number; delay?: string | number } | null | undefined;

function eventEpoch(event: StopTimeEvent): number | null {
  if (event?.time == null) return null;
  const t = Number(event.time);
  return Number.isFinite(t) ? t : null;
}

function eventDelaySec(event: StopTimeEvent): number | null {
  if (event?.delay == null) return null;
  const d = Number(event.delay);
  return Number.isFinite(d) ? d : null;
}

/**
 * CIV-3817 (#2114): a stop's delay of exactly 0 with its time on a whole minute (or no time) repeats the timetable; it
 * is not a measurement. One read of the feeds, 2026-12-02 midday, trips with a vehicle on the road: every zero-delay
 * stop time sat on a whole minute in Burlington (82 of 82) and Kingston (478 of 478), against 1% and 0% of their non-zero
 * delays; 19% in YRT. Taken as real, it made Live say "On time" with no data, against #866 (unknown, never on time).
 * A real prediction of exactly 0 s on a whole minute reads the same and is left out too: unknown, never overstated.
 */
function timetableEcho(event: StopTimeEvent, delay: number): boolean {
  if (delay !== 0) return false;
  const time = eventEpoch(event);
  return time == null || time % 60 === 0;
}

/** Read explicit delay from trip-level or any stop update (feeds like Burlington), skipping timetable echoes. */
export function explicitTripDelaySec(tripUpdate: {
  delay?: string | number;
  stopTimeUpdate?: Array<{ arrival?: StopTimeEvent; departure?: StopTimeEvent }>;
}): number | null {
  if (tripUpdate.delay != null) {
    const d = Number(tripUpdate.delay);
    if (Number.isFinite(d)) return d;
  }
  for (const stu of tripUpdate.stopTimeUpdate ?? []) {
    for (const event of [stu.arrival, stu.departure]) {
      const delay = eventDelaySec(event);
      if (delay != null && !timetableEcho(event, delay)) return delay;
    }
  }
  return null;
}

export function delayMinFromDelaySec(delaySec: number): number {
  return Math.round(delaySec / 60 * 10) / 10;
}
