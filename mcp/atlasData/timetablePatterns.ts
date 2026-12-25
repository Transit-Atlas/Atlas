/** CIV-7322: a route's stop patterns read from the timetable (timetableStops.ts). Kept apart from it: the site's build has no pipeline code, which that file reaches. */

/** One stop pattern of a direction as a row holds it: its stops in order, how many trips run it that day, and the sign most of those trips carry (null where the agency gives none). */
export interface TimetablePattern { directionId: number; stopOrder: string[]; departuresInDay: number; headsign: string | null }
export interface TimetableStops { patterns: TimetablePattern[]; names: ReadonlyMap<string, string> }
