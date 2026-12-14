// The anchor week read as it is, and the routes a picked week leaves out of it (CIV-5563, WSF).
import { DAY_NAMES, dayNumber, ymdOf, dayIndex } from './days.js';
import { type ServiceDayTable } from './types.js';
import { type ServiceWeek } from './serviceWeek.js';

/**
 * The real Monday-Sunday week holding the table's anchor, each day read as it is (no vote), or null
 * when no date of that week runs any service. Days outside the table's dates stay empty.
 */
export function anchorWeekOf(table: ServiceDayTable): ServiceWeek | null {
  const anchor = dayNumber(table.anchor);
  const monday = anchor - dayIndex(anchor);
  const byDate = new Map(table.days.map(d => [d.date, d]));
  const cells = DAY_NAMES.map((_, i) => byDate.get(ymdOf(monday + i)) ?? null);
  if (!cells.some(c => c && c.signature !== '')) return null;
  const entries = <T>(f: (c: (typeof cells)[number]) => T) => Object.fromEntries(DAY_NAMES.map((day, i) => [day, f(cells[i])])) as Record<(typeof DAY_NAMES)[number], T>;
  const dated = cells.filter((c): c is NonNullable<typeof c> => c != null);
  return {
    weekStart: ymdOf(monday),
    dates: entries(c => c?.date ?? null),
    services: entries(c => c?.services ?? []),
    substituted: [],
    period: { start: dated[0].date, end: dated[dated.length - 1].date },
    votes: entries(c => (c ? { signature: c.signature, weeks: 1, of: 1 } : null)),
    skipped: [],
  };
}

/** The route_ids with trips on any day of a week's service_ids. */
export function routesInWeek(week: Pick<ServiceWeek, 'services'>, routesOfService: ReadonlyMap<string, ReadonlySet<string>>): Set<string> {
  const routes = new Set<string>();
  for (const day of DAY_NAMES) for (const id of week.services[day]) for (const r of routesOfService.get(id) ?? []) routes.add(r);
  return routes;
}

/** Routes with trips in the anchor week that the picked week has none of, sorted. Pure. */
export function routesLeftOutOfPick(picked: ReadonlySet<string>, anchorWeek: ReadonlySet<string>): string[] {
  return [...anchorWeek].filter(r => !picked.has(r)).sort();
}
