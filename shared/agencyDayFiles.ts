/**
 * CIV-5061: an agency's route file split by day type, so the home page's first view reads one day's routes instead of
 * all three (TTC's file was 29.6 MB: Weekday 11.0, Saturday 9.0, Sunday 9.3, plus 2.7 MB of stops). A release that has
 * the split files says so in its pointer (`agencyDayFiles`); the whole `<slug>.json` stays beside them for every other
 * reader, and the app reads it whenever a release lacks the flag.
 *
 * `<slug>-day-shared.json`: everything but the day-typed route features (stop points, running times, the file's own
 * fields). `<slug>-day-weekday.json` and so on: that day's route features. Joining the shared file with all three days
 * gives back the whole file, features in the same order (the days' routes first, in DAY_TYPES order, then the rest).
 */
import { DAY_TYPES, type DayType } from './rules/days.js';

/** The pointer field's value for this layout; a reader that sees another number reads the whole file. */
export const AGENCY_DAY_FILES_VERSION = 1;

export type AgencyDayPart = DayType | 'shared';

/** What follows the slug in a day file's name, before `.json`. */
export const agencyDaySuffix = (part: AgencyDayPart) => `-day-${part.toLowerCase()}`;
export const agencyDayFileName = (slug: string, part: AgencyDayPart) => `${slug}${agencyDaySuffix(part)}.json`;

/** The day-split suffixes (`-day-shared`, `-day-weekday`, and so on), for a reader listing a folder of agency files: they are parts of an agency file, never agencies. */
export const AGENCY_DAY_SUFFIXES: readonly string[] = (['shared', ...DAY_TYPES] as AgencyDayPart[]).map(agencyDaySuffix);

type Feature = { properties?: Record<string, unknown> | null; [key: string]: unknown };
type Collection = { features: Feature[]; [key: string]: unknown };

const dayOf = (f: Feature): DayType | null => {
  const day = f.properties?.day;
  return (DAY_TYPES as readonly unknown[]).includes(day) ? day as DayType : null;
};

/** The shared file and one file per day type, from a whole route file. */
export function splitAgencyDays<C extends Collection>(data: C): { shared: C; days: Record<DayType, { type: 'FeatureCollection'; features: Feature[] }> } {
  const days = Object.fromEntries(DAY_TYPES.map(d => [d, { type: 'FeatureCollection' as const, features: [] as Feature[] }])) as Record<DayType, { type: 'FeatureCollection'; features: Feature[] }>;
  const rest: Feature[] = [];
  for (const f of data.features) {
    const day = dayOf(f);
    if (day) days[day].features.push(f);
    else rest.push(f);
  }
  return { shared: { ...data, features: rest }, days };
}

/**
 * The shared file with the day files read so far, as one collection in the whole file's order. Day files may come in
 * any order and any number; each day's routes keep their place.
 */
export function joinAgencyDays<C extends Collection>(shared: C, dayFiles: ReadonlyArray<{ features: Feature[] }>): C {
  const byDay = new Map<DayType, Feature[]>();
  for (const file of dayFiles) {
    for (const f of file.features) {
      const day = dayOf(f);
      if (!day) continue;
      const list = byDay.get(day) ?? [];
      list.push(f);
      byDay.set(day, list);
    }
  }
  return { ...shared, features: [...DAY_TYPES.flatMap(d => byDay.get(d) ?? []), ...shared.features] };
}
