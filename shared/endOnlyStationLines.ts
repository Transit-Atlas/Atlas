/**
 * CIV-7668: lines, by name, that a station's other platforms would add to a platform's stop card in a part of the day when nobody can board the route
 * there. Each was read against the published timetable. The stops' saved leaving hours (CIV-7449) keep off every other line like these. They can't
 * settle these four: OC Transpo 302 and 406 aren't in the week's timetable, and TTC 87 and 506 have buses only near 6 AM, on one of the night's two
 * mornings, when the route card's words name 2 to 3 AM. A platform whose own card already lists the route isn't here.
 * REMOVE this file, its call in stopRoutes.ts and its rows in scripts/audit/codeExceptions.ts when CIV-7277 step 3.1 counts these stops' own trips.
 */
const END_ONLY: ReadonlyArray<{ route: string; stops: readonly string[]; when: readonly string[] }> = [
  { route: 'octranspo::302', stops: ['EB990', 'EB995'], when: ['Weekday|midday'] }, // until CIV-7277 step 3.1
  { route: 'octranspo::406', stops: ['RR990'], when: ['Weekday|pmPeak'] }, // until CIV-7277 step 3.1
  { route: 'ttc::87', stops: ['13735', '13736'], when: ['Sunday|overnight'] }, // until CIV-7277 step 3.1
  { route: 'ttc::506', stops: ['13735', '13736'], when: ['Sunday|overnight'] }, // until CIV-7277 step 3.1
];

const KEYS: ReadonlySet<string> = new Set(END_ONLY.flatMap(l => l.stops.flatMap(stop => l.when.map(when => `${l.route}|${stop}|${when}`))));

/** Whether the clicked stop's card leaves the route off in the part of the day, because its buses only end at the station then. */
export function endsOnlyAtStation(clicked: { slug: string; stopId: string } | undefined, slug: string, routeId: string, day: string, period: string): boolean {
  return clicked?.slug === slug && KEYS.has(`${slug}::${routeId}|${clicked.stopId}|${day}|${period}`);
}
