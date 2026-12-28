/**
 * CIV-7668: lines, by name, that a station's other platforms would add to a platform's stop card in a part of the day when the route's buses only
 * end at the station, so nobody can board one (Community Transit 904 at Marysville Cedar and Grove, weekday PM peak: all 8 end there). Each was read
 * against the published timetable. OC Transpo 302 and 406 aren't in that timetable, so nothing shows that a bus leaves there. The saved route data can't
 * tell these from the routes that do leave. A platform whose own card already lists the route isn't here.
 * REMOVE this file, its call in stopRoutes.ts and its rows in scripts/audit/codeExceptions.ts when CIV-7449 merges with each stop's leaving hours.
 */
const END_ONLY: ReadonlyArray<{ route: string; stops: readonly string[]; when: readonly string[] }> = [
  { route: 'bart::6', stops: ['S50-2'], when: ['Weekday|evening', 'Saturday|evening', 'Sunday|evening'] },
  { route: 'communitytransit::901', stops: ['3446', '3449', '3469'], when: ['Weekday|midday', 'Weekday|pmPeak', 'Weekday|evening'] },
  { route: 'communitytransit::166', stops: ['3446', '3447', '3469'], when: ['Weekday|late'] },
  { route: 'communitytransit::904', stops: ['2883'], when: ['Weekday|pmPeak', 'Weekday|evening'] },
  { route: 'communitytransit::907', stops: ['531'], when: ['Weekday|pmPeak'] },
  { route: 'communitytransit::908', stops: ['1349'], when: ['Weekday|pmPeak', 'Weekday|evening'] },
  { route: 'octranspo::302', stops: ['EB990', 'EB995'], when: ['Weekday|midday'] },
  { route: 'octranspo::406', stops: ['RR990'], when: ['Weekday|pmPeak'] },
  { route: 'ttc::87', stops: ['13735', '13736'], when: ['Sunday|overnight'] },
  { route: 'ttc::506', stops: ['13735', '13736'], when: ['Sunday|overnight'] },
  { route: 'valleymetro::SME', stops: ['183', '306', '9560', '9561'], when: ['Weekday|pmPeak'] },
  { route: 'valleymetro::70', stops: ['183', '9137', '9560', '9561'], when: ['Saturday|late', 'Sunday|late'] },
  { route: 'valleymetro::30', stops: ['183', '306', '9560', '9561'], when: ['Sunday|late'] },
];

/**
 * CIV-7795 (Strategy, 2026-12-28): rows, by name, whose one bus in that part of the day ends at the stop itself (StarMetro F at Appleyard and Jackson
 * Bluff: 7:02 PM is the last one's last stop, and the saved count has it as a trip). Read against the published timetable. These rows came back
 * when a sign that names no place stopped hiding them. REMOVE when CIV-7277 step 3.1
 * counts each row's own buses; CIV-7449's saved hours settle a row like these only from 2 to 6 AM.
 */
const END_ONLY_ROWS: typeof END_ONLY = [
  { route: 'starmetro::F', stops: ['STARNB'], when: ['Weekday|evening'] },
  { route: 'starmetro::SATF', stops: ['STARNB'], when: ['Saturday|evening'] },
  { route: 'tricounty-link::6292', stops: ['2324961'], when: ['Weekday|evening'] },
  { route: 'west-kootenay::46-WKT', stops: ['160057'], when: ['Weekday|amPeak'] },
];

const KEYS: ReadonlySet<string> = new Set(END_ONLY.flatMap(l => l.stops.flatMap(stop => l.when.map(when => `${l.route}|${stop}|${when}`))));

/** Whether the clicked stop's card leaves the route off in the part of the day, because its buses only end at the station then. */
export function endsOnlyAtStation(clicked: { slug: string; stopId: string } | undefined, slug: string, routeId: string, day: string, period: string): boolean {
  return clicked?.slug === slug && KEYS.has(`${slug}::${routeId}|${clicked.stopId}|${day}|${period}`);
}

const ROW_KEYS: ReadonlySet<string> = new Set(END_ONLY_ROWS.flatMap(l => l.stops.flatMap(stop => l.when.map(when => `${l.route}|${stop}|${when}`))));

/**
 * Takes off a stop's routes the rows none of whose buses leave from it, and a route with no row left: those named above, and a row whose sign names no
 * place that ends here (endsHere, CIV-7795: Metro-North's New Haven line read "to Direction 1" at New Haven).
 */
export function dropRowsThatOnlyEnd(routes: Map<string, { branches: Map<string, { rKey: string; stopId?: string; endsHere?: true }> }>, day: string, period: string): void {
  for (const [name, { branches }] of routes) {
    const before = branches.size;
    for (const [key, b] of branches) if (b.endsHere || ROW_KEYS.has(`${b.rKey}|${b.stopId}|${day}|${period}`)) branches.delete(key);
    if (before > 0 && branches.size === 0) routes.delete(name);
  }
}
