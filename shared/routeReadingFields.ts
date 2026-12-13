/**
 * CIV-3641 (CIV-3534 Phase 2, step a): the one place a screen, page or tool reads a route row's published hourly waits
 * (headwayByHour), stretch readings (stretchMeta) and filter number (routeFilterHeadway). Stretch readings are built on
 * shared/measuringStop.ts (CIV-3513), whose guard allows no other stretch-slot reads. Each accessor returns exactly
 * what its readers read from the field today, with no rule of its own: moving a reader here changes no value. Picking
 * one rule where readers differ (direction, irregular, the "all" period) is a later, separate step that goes to Ryan.
 *
 * Every reader imports from here (shared/routeReading.ts holds the app's period readings built on top).
 * The route-reading guard (src/utils/__tests__/routeReadingGuard.test.ts) allows only these two files to name the fields.
 */
import type { HeadwayByHour } from './routeProperties.js';
import { directionHourly, directionStretch, type MainStretch } from './measuringStop.js';
import { MAIN_STRETCH_READINGS_ENABLED } from './rules/flags.js';

/** The property name of a row's published hourly waits, for a script that copies the field whole (build-headway-filter-fixture.ts). */
export const HOURLY_FIELD = 'headwayByHour' as const;

/** A row that may carry published hourly waits, and its direction's main-stretch hours (for readers' own parameter types). */
export type WithHours = {
  headwayByHour?: HeadwayByHour | null;
  stretchMeta?: { main?: Pick<MainStretch, 'rows' | 'hourly'> | null } | null;
  /** CIV-4561: the same main-stretch hours as their own field, on data built after Phase 4's pipeline change. */
  mainStretchHourly?: HeadwayByHour | null;
};

/** A row that may carry stretch readings, typed by its readers' own main and tail shapes. */
export type WithStretches<M, T = M> = { stretchMeta?: { main?: M | null; tails?: T[] } | null };

/**
 * CIV-4166 (CIV-3534 Phase 4): where a row's hourly waits are read. 'row': the row's own published waits (today).
 * 'mainStretch': its direction's main-stretch waits (measuringStop's directionHourly), falling back to the row's own on
 * data without stretches. It reads the row's own main-stretch field where the data has one (CIV-4566), else works it out
 * from stretchMeta: the same hours either way. The default follows MAIN_STRETCH_READINGS_ENABLED (shared/rules/flags.ts), on since Ryan's go (2026-12-08).
 */
export type FieldReading = 'row' | 'mainStretch';
const DEFAULT_FIELD_READING: FieldReading = MAIN_STRETCH_READINGS_ENABLED ? 'mainStretch' : 'row';

/** The row's typical wait in each clock hour, as published (undefined when the row has none). */
export function hourlyHeadways(row: WithHours, reading: FieldReading = DEFAULT_FIELD_READING): HeadwayByHour | undefined {
  if (reading === 'mainStretch') return row[MAIN_STRETCH_HOURLY_FIELD] ?? directionHourly(row) ?? row.headwayByHour ?? undefined;
  return row.headwayByHour ?? undefined;
}

/** A copy of the row with its hourly waits replaced (the route card's map-stop reading, shared/routeCardMapStop.ts). */
export function withHourlyHeadways<T extends WithHours>(row: T, hourly: HeadwayByHour): T {
  return { ...row, headwayByHour: hourly };
}

/** The row's typical wait in one clock hour (undefined when not published for that hour). */
export function headwayInHour(row: WithHours, hour: number, reading: FieldReading = DEFAULT_FIELD_READING): number | null | undefined {
  if (reading === 'mainStretch') return hourlyHeadways(row, reading)?.[hour];
  return row.headwayByHour?.[hour];
}

/**
 * Stretch readings come from shared/measuringStop.ts (CIV-3513): the direction's main stretch (directionStretch), its
 * branch stretches in order (tailStretches), every stretch (allStretches) and the stretch a card row stands for (rowStretch).
 */
export { directionStretch as mainStretch, tailStretches as branchStretches, allStretches, rowStretch as ownStretch } from './measuringStop.js';

/** The main stretch of the first row in a list that carries one (null when none does), as the route card reads it. */
export function firstMainStretch<M>(rows: readonly Parameters<typeof directionStretch<M>>[0][]): M | null {
  return directionStretch(rows.find(row => directionStretch(row)));
}

/**
 * CIV-3677: puts a feature's stretch readings back on a properties object, for the one mover that splits them between the
 * route file and the sections file (shared/agencySections.ts). Writes exactly the object it is given.
 */
export function setStretches<M, T>(props: Record<string, unknown>, stretches: { main: M | null; tails: T[] }): void {
  props.stretchMeta = stretches;
}

/** A row that may carry its first and last boardings (pipeline/process-core.ts; CIV-2229, #1791, CIV-4165). */
export type WithBoardings = { tripStartFirst?: number | null; tripStartLast?: number | null; fullTripFirst?: number | null; fullTripLast?: number | null };

/** 'full': only buses that run the row's whole line (CIV-4165); 'all': every trip of the route direction's day (#2190). */
export type BoardingReading = 'full' | 'all';

/**
 * CIV-4165 (Ryan, 2026-12-07, picked 1): the row's first bus, read where it leaves its first stop, counting only buses that
 * run the whole route. Data from before the full-route field reads every trip's start (tripStartFirst). Undefined when the
 * row carries neither; null when its first trip leaves before the day window.
 */
export function boardingFirst(row: WithBoardings, reading: BoardingReading = 'full'): number | null | undefined {
  return reading === 'full' && row.fullTripFirst !== undefined ? row.fullTripFirst : row.tripStartFirst;
}

/** The row's last bus, as boardingFirst reads its first. */
export function boardingLast(row: WithBoardings, reading: BoardingReading = 'full'): number | null | undefined {
  return reading === 'full' && row.fullTripLast !== undefined ? row.fullTripLast : row.tripStartLast;
}

/** The filter's number for a row in a period (the map's frequency filter and colour): shared/routeHeadwayFilter.ts. */
export { routeFilterHeadway as filterHeadway } from './routeHeadwayFilter.js';

/**
 * CIV-4561 (CIV-3534 Phase 4, for CIV-4167): the main stretch's hourly series as its own row field, beside headwayByHour and
 * stretchMeta, so a reader that moves onto it needs no stretch slot. hourlyHeadways' 'mainStretch' reading reads it first (CIV-4566).
 */
export const MAIN_STRETCH_HOURLY_FIELD = 'mainStretchHourly' as const;

/** The value the pipeline writes in MAIN_STRETCH_HOURLY_FIELD: the direction's main-stretch hours (directionHourly), or null. */
export function mainStretchHourlyValue(row: WithHours): HeadwayByHour | null {
  return directionHourly(row);
}

/**
 * CIV-4562 (CIV-3534 Phase 4, for CIV-4168): the main stretch's first and last departure at its reference stop
 * (stretchMeta.main.span, CIV-1611) as their own row fields, beside tripStartFirst/Last and fullTripFirst/Last. Added only;
 * nothing reads them yet.
 */
export const MAIN_STRETCH_FIRST_FIELD = 'mainStretchFirst' as const;
export const MAIN_STRETCH_LAST_FIELD = 'mainStretchLast' as const;

/** The values the pipeline writes in MAIN_STRETCH_FIRST_FIELD/MAIN_STRETCH_LAST_FIELD; null where the main stretch has no span. */
export function mainStretchSpanValues(row: { stretchMeta?: { main?: Pick<MainStretch, 'span'> | null } | null }): { first: number | null; last: number | null } | null {
  const main = directionStretch(row);
  if (!main) return null;
  return { first: main.span?.first ?? null, last: main.span?.last ?? null };
}
