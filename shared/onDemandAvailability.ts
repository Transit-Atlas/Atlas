import type * as GeoJSON from 'geojson';
import { type DayType } from './dayTypes.js';
import { TIME_PERIODS, type PeriodKey } from './config.js';
import { timeRange } from './timeText.js';
import { DAY_TYPES, DAYS_SUNDAY_FIRST, SHORT_DAY_LABELS } from './rules/days.js';
import { toGtfsHour } from './rules/periods.js';
import { zoneCoveredBy } from './zoneGeometry.js';

export type OnDemandPeriod = 'all' | PeriodKey;
export interface OnDemandHours {
  startHour: number;
  endHour: number;
}

/**
 * Hours by day type. `Friday` is optional and set only for a service whose Friday differs from Monday to Thursday
 * (CyRide's Moonlight Express runs Friday and Saturday nights, #1440). With it, `Weekday` means Monday to Thursday on
 * the hours rows; a picked `Weekday` on the map and the running note reads it alone, so Friday-only service is never
 * claimed for Monday to Thursday, while "Now" on a Friday reads `Friday` (CIV-4798, onDemandWindowsFor). Older data without `Friday` reads exactly as before.
 */
export type OnDemandAvailability = Partial<Record<DayType, readonly OnDemandHours[]>> & {
  Friday?: readonly OnDemandHours[];
};

/**
 * CIV-4798: the windows a day reads. `friday` is true only where the date is known to be a Friday ("Now" on the map, the
 * card's running note); then a service with its own Friday hours reads them, so Link's Friday 7–10 PM counts as running
 * on a Friday evening. A picked "Weekday" stays Monday to Thursday, so Friday-only service is never claimed for it.
 */
export function onDemandWindowsFor(availability: OnDemandAvailability | undefined, day: DayType, friday = false): readonly OnDemandHours[] | undefined {
  if (friday && day === 'Weekday' && availability?.Friday) return availability.Friday;
  return availability?.[day];
}

/**
 * CIV-4798: whether it is Friday's service day at the agency now: Friday from 6 AM until Saturday before 6 AM, as the
 * period rules read hours (toGtfsHour). Without a usable time zone, the viewer's clock.
 */
export function isFridayServiceDayIn(timeZone: string | null | undefined, now: Date = new Date()): boolean {
  let dayIndex = now.getDay();
  let hour = now.getHours();
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now);
      dayIndex = DAYS_SUNDAY_FIRST.indexOf(parts.find(p => p.type === 'weekday')?.value as typeof DAYS_SUNDAY_FIRST[number]);
      hour = Number(parts.find(p => p.type === 'hour')?.value) % 24;
    } catch {
      // An unrecognized time zone falls back to the viewer's clock.
    }
  }
  const serviceDayIndex = toGtfsHour(hour) >= 24 ? (dayIndex + 6) % 7 : dayIndex;
  return DAYS_SUNDAY_FIRST[serviceDayIndex] === 'Friday';
}

/** Unknown availability stays visible; authored schedules can opt into exact filtering. */
export function isOnDemandActive(
  availability: OnDemandAvailability | undefined,
  day: DayType,
  period: OnDemandPeriod,
  friday = false,
): boolean {
  if (!availability) return true;
  const operatingWindows = onDemandWindowsFor(availability, day, friday);
  if (!operatingWindows) return true;
  if (period === 'all') return operatingWindows.length > 0;
  const selectedPeriod = TIME_PERIODS.find(candidate => candidate.key === period);
  if (!selectedPeriod) return true;
  return operatingWindows.some(window =>
    window.startHour < selectedPeriod.endHour && window.endHour > selectedPeriod.startHour,
  );
}


/** How riders are picked up, stated only where the agency's data says so. */
export type OnDemandPickupMethod = 'door-to-door' | 'curb-to-curb' | 'virtual-stops' | 'fixed-stops' | 'connection-points' | 'transfer-point-trips';

export interface OnDemandPickup {
  method: OnDemandPickupMethod;
  /** Agency wording that adds to the generic sentence, e.g. "There are no fixed stops." */
  note?: string;
}

export interface OnDemandZoneDetails {
  serviceName?: string;
  serviceHours?: string;
  /** Text-only qualifiers that structured hours can't express, e.g. holidays. */
  hoursNote?: string;
  availability?: OnDemandAvailability;
  pickup?: OnDemandPickup;
  /** Where these hours come from, when it isn't the zone's own source. */
  hoursSource?: { url: string; retrievedAt: string };
  /** Last day a temporary zone is expected to run (YYYY-MM-DD); the publish gate blocks it after. */
  validUntil?: string;
  /**
   * First day a zone runs (YYYY-MM-DD), for a change announced ahead (CIV-1753: Chandler Flex's 2027 area).
   * The release keeps the zone; the app hides it until this day in the agency's local date, so the swap
   * needs no republish. Pair it with validUntil (the day before) on the zone it replaces.
   */
  validFrom?: string;
  /** Set by onDemandZonesInEffect, never in the data: a later zone of the same service takes over all of this one, so service here doesn't end. */
  takenOver?: boolean;
  /** Where a trip can go in this zone, when it differs from the service's rule (CIV-1427: Tri Delta's Brentwood). */
  tripRules?: string;
}

/** Structural subset of an agency's on-demand service used for hours and pickup lookups. */
export interface OnDemandServiceDetails extends OnDemandZoneDetails {
  features: readonly { properties?: unknown }[];
  stopFeatures?: readonly { properties?: unknown }[];
  tripRules?: string;
  zoneMetadata?: Record<string, OnDemandZoneDetails>;
}

export interface ResolvedOnDemandZone extends OnDemandZoneDetails {
  /** False when the zone belongs to a different service than the parent (e.g. Hamilton Trans-Cab beside myRide). */
  sameServiceAsParent: boolean;
  tripRules?: string;
  /** The last day of service here, for every reader to say: validUntil, unless a later zone takes over all of this one. */
  lastDay?: string;
}

function areaNameOf(properties: unknown): string | undefined {
  const name = (properties as { areaName?: unknown } | null | undefined)?.areaName;
  return typeof name === 'string' && name ? name : undefined;
}

/**
 * Resolve the details that apply to one zone. A zone inherits the parent
 * service's hours and pickup method only when it is part of that same service;
 * a separately named service never borrows another service's hours.
 */
export function resolveOnDemandZone(service: OnDemandServiceDetails, areaName: string | undefined): ResolvedOnDemandZone {
  const zone = areaName ? service.zoneMetadata?.[areaName] : undefined;
  if (!zone) {
    return {
      sameServiceAsParent: true,
      serviceName: service.serviceName,
      serviceHours: service.serviceHours,
      hoursNote: service.hoursNote,
      availability: service.availability,
      pickup: service.pickup,
      tripRules: service.tripRules,
      // #2344 (CIV-4973): the last day travels with the zone, so every reader can say it.
      validUntil: service.validUntil,
      lastDay: service.validUntil,
    };
  }
  const sameService = !zone.serviceName || zone.serviceName === service.serviceName;
  const lastDay = zone.takenOver ? undefined : zone.validUntil;
  if (!sameService) return { ...zone, sameServiceAsParent: false, lastDay };
  return {
    sameServiceAsParent: true,
    serviceName: zone.serviceName ?? service.serviceName,
    serviceHours: zone.availability ? zone.serviceHours : zone.serviceHours ?? service.serviceHours,
    hoursNote: zone.hoursNote ?? service.hoursNote,
    availability: zone.availability ?? service.availability,
    pickup: zone.pickup ?? service.pickup,
    tripRules: zone.tripRules ?? service.tripRules,
    validUntil: zone.validUntil ?? service.validUntil,
    lastDay: zone.takenOver ? undefined : zone.validUntil ?? service.validUntil,
  };
}

/**
 * Zone names a stop belongs to: an exact polygon name, or a ", "-joined list of polygon names. A
 * stop-only service with no polygon (Grande Prairie's Late Night, which runs between any two transit
 * stops) is named by its zoneMetadata entry, so its stops follow their own hours.
 */
export function onDemandStopZoneNames(service: OnDemandServiceDetails, stopProperties: unknown): string[] {
  const areaName = areaNameOf(stopProperties);
  if (!areaName) return [];
  const zoneNames = new Set([
    ...service.features.map(feature => areaNameOf(feature.properties)).filter((name): name is string => !!name),
    ...Object.keys(service.zoneMetadata ?? {}),
  ]);
  if (zoneNames.has(areaName)) return [areaName];
  return areaName.split(', ').filter(name => zoneNames.has(name));
}

export type OnDemandRunningState = 'running' | 'not-running' | 'unknown';

/** Like isOnDemandActive, but distinguishes "no hours on file" from "running". */
export function onDemandRunningState(
  availability: OnDemandAvailability | undefined,
  day: DayType,
  period: OnDemandPeriod,
  friday = false,
): OnDemandRunningState {
  if (!availability || !onDemandWindowsFor(availability, day, friday)) return 'unknown';
  if (period !== 'all' && !TIME_PERIODS.some(candidate => candidate.key === period)) return 'unknown';
  return isOnDemandActive(availability, day, period, friday) ? 'running' : 'not-running';
}

/**
 * Today's date (YYYY-MM-DD) where the agency is. With no time zone on file, use the last place on
 * Earth to reach midnight, so a zone is never dropped before its last day has ended anywhere.
 */
export function localDateIn(timeZone: string | null | undefined, now: Date = new Date()): string {
  return dateFormatIn(timeZone || 'Etc/GMT+12').format(now);
}

/** #1697: one formatter per zone. Building one costs far more than using it, and the map asks once per agency at start. */
const dateFormats = new Map<string, Intl.DateTimeFormat>();
function dateFormatIn(timeZone: string): Intl.DateTimeFormat {
  let format = dateFormats.get(timeZone);
  if (!format) {
    try {
      format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    } catch {
      format = dateFormatIn('Etc/GMT+12');
    }
    dateFormats.set(timeZone, format);
  }
  return format;
}

/** The service without the named zones, their hours, and any stops tied only to them. */
function withoutZones<T extends {
  features: readonly { properties?: unknown }[];
  stopFeatures?: readonly { properties?: unknown }[];
  zoneMetadata?: Record<string, OnDemandZoneDetails>;
}>(service: T, dropped: ReadonlySet<string>): T {
  if (dropped.size === 0) return service;
  const keepStop = (stop: { properties?: unknown }) => {
    const names = (areaNameOf(stop.properties) ?? '').split(', ').filter(Boolean);
    return names.length === 0 || names.some(name => !dropped.has(name));
  };
  return {
    ...service,
    features: service.features.filter(f => !dropped.has(areaNameOf(f.properties) ?? '')),
    ...(service.stopFeatures ? { stopFeatures: service.stopFeatures.filter(keepStop) } : {}),
    zoneMetadata: Object.fromEntries(Object.entries(service.zoneMetadata ?? {}).filter(([name]) => !dropped.has(name))),
  };
}

function zonesWhere(zoneMetadata: Record<string, OnDemandZoneDetails> | undefined, test: (zone: OnDemandZoneDetails) => boolean): Set<string> {
  return new Set(Object.entries(zoneMetadata ?? {}).filter(([, zone]) => test(zone)).map(([name]) => name));
}

/**
 * The service with every zone past its last day removed, along with its hours and any stops tied
 * only to it. The release build uses this: zones that start later (validFrom) stay in the release.
 */
export function withoutExpiredOnDemandZones<T extends {
  features: readonly { properties?: unknown }[];
  stopFeatures?: readonly { properties?: unknown }[];
  zoneMetadata?: Record<string, OnDemandZoneDetails>;
}>(service: T, today: string): T {
  return withoutZones(service, zonesWhere(service.zoneMetadata, zone => !!zone.validUntil && zone.validUntil < today));
}

const dayAfter = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * CIV-6317: marks each zone whose place is taken, with no day between, by later zones of the same service that cover all of
 * it (Chandler Flex's January 2027 area), so no reader says service ends there. A part left uncovered keeps the last day.
 */
function withTakeovers<T extends {
  features: readonly { properties?: unknown }[];
  zoneMetadata?: Record<string, OnDemandZoneDetails>;
}>(service: T): T {
  const zones = Object.entries(service.zoneMetadata ?? {});
  const shapesOf = (name: string) => service.features.filter(f => areaNameOf(f.properties) === name)
    .map(f => (f as { geometry?: GeoJSON.Geometry | null }).geometry ?? null);
  const parentName = (service as { serviceName?: string }).serviceName;
  const taken = zones.filter(([name, zone]) => {
    const until = zone.validUntil;
    if (!until) return false;
    const later = zones.filter(([other, z]) => other !== name && !!z.validFrom && z.validFrom > (zone.validFrom ?? '') && z.validFrom <= dayAfter(until)
      && (!z.validUntil || z.validUntil > until) && (z.serviceName ?? parentName) === (zone.serviceName ?? parentName));
    const shapes = later.length ? shapesOf(name) : [];
    const covers = later.flatMap(([other]) => shapesOf(other));
    return shapes.length > 0 && shapes.every(shape => zoneCoveredBy(shape, covers));
  }).map(([name]) => name);
  if (!taken.length) return service;
  return { ...service, zoneMetadata: { ...service.zoneMetadata, ...Object.fromEntries(taken.map(name => [name, { ...service.zoneMetadata![name], takenOver: true }])) } };
}

/**
 * Only the zones running on `today` (the agency's local date): past their last day (validUntil) or
 * before their first day (validFrom) are removed. One rule for every surface in the app: the
 * loader applies it, so the map, cards and search all see the same zones.
 */
export function onDemandZonesInEffect<T extends {
  features: readonly { properties?: unknown }[];
  stopFeatures?: readonly { properties?: unknown }[];
  zoneMetadata?: Record<string, OnDemandZoneDetails>;
}>(service: T, today: string): T {
  return withoutZones(withTakeovers(service), zonesWhere(service.zoneMetadata, zone =>
    (!!zone.validUntil && zone.validUntil < today) || (!!zone.validFrom && zone.validFrom > today)));
}

/** A temporary zone (or service) whose last day, validUntil, is before `today`. */
export function isOnDemandZoneExpired(service: OnDemandServiceDetails, areaName: string | undefined, today: string): boolean {
  const zone = areaName ? service.zoneMetadata?.[areaName] : undefined;
  const until = zone?.validUntil ?? service.validUntil;
  return !!until && until < today;
}

/** A zone (or service) whose first day, validFrom, is after `today`. */
export function isOnDemandZoneUpcoming(service: OnDemandServiceDetails, areaName: string | undefined, today: string): boolean {
  const zone = areaName ? service.zoneMetadata?.[areaName] : undefined;
  const from = zone?.validFrom ?? service.validFrom;
  return !!from && from > today;
}

/**
 * Whether a polygon should be drawn for the selected day and period. Unknown hours stay visible; a
 * zone past its last day or before its first day (in the agency's local date, `today`) never is.
 */
export function isOnDemandZoneShown(service: OnDemandServiceDetails, areaName: string | undefined, day: DayType, period: OnDemandPeriod, today?: string, friday = false): boolean {
  if (today && (isOnDemandZoneExpired(service, areaName, today) || isOnDemandZoneUpcoming(service, areaName, today))) return false;
  return onDemandRunningState(resolveOnDemandZone(service, areaName).availability, day, period, friday) !== 'not-running';
}

/**
 * Whether a stop or transfer point should be drawn. A stop tied to zones follows
 * those zones' hours; a stop with no zone follows the service's own hours.
 */
export function isOnDemandStopShown(service: OnDemandServiceDetails, stopProperties: unknown, day: DayType, period: OnDemandPeriod, today?: string, friday = false): boolean {
  const zones = onDemandStopZoneNames(service, stopProperties);
  if (zones.length === 0) return isOnDemandZoneShown(service, undefined, day, period, today, friday);
  return zones.some(zone => isOnDemandZoneShown(service, zone, day, period, today, friday));
}

/** True when hours for the selected day are on file for this stop or zone. */
export function onDemandHoursConfirmed(service: OnDemandServiceDetails, areaNames: readonly string[], day: DayType, friday = false): boolean {
  const names = areaNames.length ? areaNames : [undefined];
  return names.every(name => !!onDemandWindowsFor(resolveOnDemandZone(service, name).availability, day, friday));
}

/** Service that runs round the clock (Ryan, CIV-1095 Q2): "24 hours", not "12 AM–12 AM". */
export const ROUND_THE_CLOCK_HOURS = '24 hours';

/** One time range: "6 AM–4 PM" (CIV-1095); a window covering the whole day (0–24, or start = end) reads "24 hours". */
export function formatOnDemandHoursRange(window: OnDemandHours): string {
  const span = window.endHour - window.startHour;
  if (span >= 24 || span === 0) return ROUND_THE_CLOCK_HOURS;
  return timeRange(window.startHour * 60, window.endHour * 60);
}

function formatWindows(windows: readonly OnDemandHours[]): string {
  return windows.map(formatOnDemandHoursRange).join(', ');
}

const DAY_GROUP_LABELS: Record<string, string> = {
  'Weekday': 'Mon–Fri',
  'Saturday': 'Sat',
  'Sunday': 'Sun',
  'Weekday,Saturday': 'Mon–Sat',
  'Saturday,Sunday': 'Sat–Sun',
  'Weekday,Sunday': 'Sun–Fri',
  'Weekday,Saturday,Sunday': 'Daily',
};

export interface OnDemandHoursLine {
  dayTypes: DayType[];
  text: string;
  /** The line's days ("Mon–Fri") and its times in words ("6 AM–4 PM", or "No service"), for the hours rows. */
  days: string;
  times: string;
  windows: readonly OnDemandHours[];
}

/**
 * Hours lines built from structured availability, combining day types with
 * identical windows. Day types missing from the data are left out rather than
 * guessed; an empty list means the agency publishes no service that day.
 */
export function formatOnDemandHoursLines(availability: OnDemandAvailability | undefined): OnDemandHoursLine[] {
  if (!availability) return [];
  // A separate Friday splits the weekday row into Mon–Thu and Fri (#1440); without one, rows read as before.
  if (availability.Friday) return formatHoursLinesWithFriday(availability);
  const groups = new Map<string, DayType[]>();
  for (const day of DAY_TYPES) {
    const windows = availability[day];
    if (!windows) continue;
    groups.set(windowsKey(windows), [...(groups.get(windowsKey(windows)) ?? []), day]);
  }
  return [...groups.entries()].map(([key, dayTypes]) => hoursLine(key, dayTypes, DAY_GROUP_LABELS[dayTypes.join(',')], availability[dayTypes[0]] ?? []));
}

function windowsKey(windows: readonly OnDemandHours[]): string {
  return JSON.stringify(windows.map(window => [Math.round(window.startHour * 60), Math.round(window.endHour * 60)]));
}

function hoursLine(key: string, dayTypes: DayType[], label: string, windows: readonly OnDemandHours[]): OnDemandHoursLine {
  return {
    dayTypes,
    text: key === '[]' ? `${label}: no service` : `${label} ${formatWindows(windows)}`,
    days: label,
    times: key === '[]' ? 'No service' : formatWindows(windows),
    windows,
  };
}

/** Days of the week in order, Monday first, and the short names a run of them reads as ("Fri–Sat"). */
const FRIDAY_SLOTS = [
  { slot: 'Weekday', dayType: 'Weekday', days: [0, 1, 2, 3] },
  { slot: 'Friday', dayType: 'Weekday', days: [4] },
  { slot: 'Saturday', dayType: 'Saturday', days: [5] },
  { slot: 'Sunday', dayType: 'Sunday', days: [6] },
] as const;

/** "Mon–Thu", "Fri–Sat", "Mon–Thu, Sat": runs of consecutive days, joined. */
function weekDaysLabel(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const day of sorted) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === day - 1) run.push(day); else runs.push([day]);
  }
  if (sorted.length === 7) return 'Daily';
  return runs.map(run => run.length === 1 ? SHORT_DAY_LABELS[run[0]] : `${SHORT_DAY_LABELS[run[0]]}–${SHORT_DAY_LABELS[run[run.length - 1]]}`).join(', ');
}

function formatHoursLinesWithFriday(availability: OnDemandAvailability): OnDemandHoursLine[] {
  const groups = new Map<string, { days: number[]; dayTypes: Set<DayType>; windows: readonly OnDemandHours[] }>();
  for (const { slot, dayType, days } of FRIDAY_SLOTS) {
    const windows = availability[slot];
    if (!windows) continue;
    const key = windowsKey(windows);
    const group = groups.get(key) ?? { days: [], dayTypes: new Set<DayType>(), windows };
    group.days.push(...days);
    group.dayTypes.add(dayType);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => hoursLine(key, [...group.dayTypes], weekDaysLabel(group.days), group.windows));
}

/**
 * The note above a zone's hours: only "Hours unavailable" (Ryan's wording, 2026-10-27), so the card never claims service
 * it can't show. CIV-2900 (Ryan, 2026-11-24, "1"): no "Running during …" or "Not running at this time" line, as fixed
 * routes have none; the hours bars say when the zone runs.
 */
export function onDemandRunningNote(availability: OnDemandAvailability | undefined, day: DayType, period: OnDemandPeriod, friday = false): string | null {
  return onDemandRunningState(availability, day, period, friday) === 'unknown' ? 'Hours unavailable' : null;
}

export interface OnDemandPickupStop {
  serviceType?: string;
}

/** CIV-3189: an agency's on-demand service drawn as a boundary (its zones, stops and source), shared by the app and the pipeline's on-demand release. */
export interface OnDemandArea {
  features: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>[];
  stopFeatures?: GeoJSON.Feature<GeoJSON.Point>[];
  sourceUrl: string;
  sourceLabel: string;
  sourceRetrievedAt?: string;
  /** Source wording for hours; shown only when structured availability is missing. */
  serviceHours?: string;
  /** Qualifiers structured hours can't express, e.g. holidays. */
  hoursNote?: string;
  /** The service's own name. */
  serviceName?: string;
  /** A trip restriction riders must know, e.g. which trips a zone can serve. */
  tripRules?: string;
  availability?: OnDemandAvailability;
  pickup?: OnDemandPickup;
  zoneMetadata?: Record<string, OnDemandZoneDetails>;
}
