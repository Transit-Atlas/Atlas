import { hourRange } from './timeText';
import { STRETCH_NIGHT_END_MIN, STRETCH_NIGHT_START_MIN } from './rules/periods';

/** The Night Service grades (CIV-1329): every 30, 60 or 90 minutes or better, 2 to 5 AM. 90 is offered on the Night Service page only. */
export const NIGHT_GRADES = [30, 60, 90] as const;
export type NightServiceFrequency = (typeof NIGHT_GRADES)[number];
/** The strictest and loosest grades (30 and 90), named so screens don't retype them (CIV-3743). */
export const NIGHT_GRADE_STRICTEST: NightServiceFrequency = NIGHT_GRADES[0];
export const NIGHT_GRADE_WIDEST: NightServiceFrequency = NIGHT_GRADES[NIGHT_GRADES.length - 1];
/** The grade the Night Service page and its map open at, and the one a link leaves out (60). */
export const DEFAULT_NIGHT_GRADE: NightServiceFrequency = 60;
/** The night hours the grades read, "2–5 AM" (docs/style/TEXT.md's time format), from the pipeline's own window. */
/** The Overnight map view's name: its map key, back links and list title read it (its story's words are in Atlas-Editorial, CIV-5082). */
export const OVERNIGHT_TITLE = 'Overnight service';

export const NIGHT_HOURS_LABEL = hourRange(STRETCH_NIGHT_START_MIN / 60 - 24, STRETCH_NIGHT_END_MIN / 60 - 24);

/** CIV-1329: the loosest grade the Overnight mode counts; 90 is the Night Service page's alone. */
export const OVERNIGHT_NIGHT_GRADE: NightServiceFrequency = 60;

export type NightFlags = { nightService30?: unknown; nightService60?: unknown; nightService90?: unknown; nightService?: unknown };

/**
 * A row's best night grade, or null when it does not run through the night. The grades come from one verdict
 * (pipeline/tripSets.ts directionNightVerdict at 30, 60 and 90, or hasNightServiceAtShapeEndpoints for rows without
 * stretches), so a row at 30 is also at 60 and 90. nightService is the older 60.
 */
export function rowNightGrade(row: NightFlags | null | undefined): NightServiceFrequency | null {
  if (row?.nightService30 === true) return 30;
  if (row?.nightService60 === true || row?.nightService === true) return 60;
  if (row?.nightService90 === true) return 90;
  return null;
}

/** The row passes the Night Service check at `frequency` (each grade includes the stricter ones). */
export function rowPassesNightGrade(row: NightFlags | null | undefined, frequency: NightServiceFrequency): boolean {
  const grade = rowNightGrade(row);
  return grade != null && grade <= frequency;
}

/**
 * A route's night value for a list (CIV-931): the grade the Night mode checks over 2am to 5am, never a
 * daytime headway. The loosest grade of its lit rows, so a list never overstates it: one row at 60 makes
 * the route 60, one at 90 makes it 90.
 */
export function routeNightGrade(rows: ReadonlyArray<NightFlags>): NightServiceFrequency {
  const grades = rows.map(rowNightGrade);
  if (grades.length > 0 && grades.every(g => g === NIGHT_GRADE_STRICTEST)) return NIGHT_GRADE_STRICTEST;
  return grades.some(g => g === NIGHT_GRADE_WIDEST) ? NIGHT_GRADE_WIDEST : DEFAULT_NIGHT_GRADE;
}

/**
 * #1322: the Overnight test. A row runs through the night when it passes the Night Service check at 60 (2am to 5am,
 * no gap between buses over 60 minutes, from the night verdict); 30 implies it, and nightService is the older 60.
 * The Overnight period reads it (tileNightServiceExpr is its tile twin), so a first trip at 3 AM is never overnight
 * service. CIV-1329 (Ryan, 2026-11-04: "i only meant to include 90 mins in" the Night Service page): the 90 grade
 * is for that page only (rowPassesNightGrade(row, 90)); the Overnight mode stays at 30 and 60.
 */
export function rowRunsThroughNight(row: NightFlags | null | undefined): boolean {
  return rowPassesNightGrade(row, OVERNIGHT_NIGHT_GRADE);
}

/** MapLibre twin of rowRunsThroughNight, for tile filters (shared/tileFilterExprs.ts). */
export function tileNightServiceExpr(): unknown[] {
  return ['any',
    ['==', ['get', 'nightService30'], true],
    ['==', ['get', 'nightService60'], true],
    ['==', ['get', 'nightService'], true],
  ];
}

/**
 * CIV-1331: a route runs through the night only when every direction does (the settled rule: never one direction
 * alone). Each direction (by directionId) needs a row that passes rowRunsThroughNight. Stretch rows already carry the
 * route's every-direction verdict; rows without stretch data are graded one by one, so this is where their directions
 * are combined.
 */
export function routeRunsThroughNight(rows: ReadonlyArray<NightFlags & { directionId?: unknown }>, grade: NightServiceFrequency = OVERNIGHT_NIGHT_GRADE): boolean {
  if (rows.length === 0) return false;
  // CIV-4368 (#2230): at a grade (the Night page and night_service list routes at 90 or better), every direction too.
  const byDirection = new Map<unknown, boolean>();
  for (const row of rows) byDirection.set(row.directionId ?? null, (byDirection.get(row.directionId ?? null) ?? false) || rowPassesNightGrade(row, grade));
  return [...byDirection.values()].every(Boolean);
}
