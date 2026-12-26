import type { ShapeProperties, TimePeriod } from './cardTypes';
import { PERIOD_MINUTES } from './config';
import { directionStretch } from './measuringStop';

/**
 * CIV-6775 (Strategy, 2026-12-24): the one list of cards (agency::route's short name::direction|day|part of the day) that read as they did before the
 * trip counts, with no Shared stretch line, by name. The line would be read at the last stop of buses nobody can board there (SamTrans 138,
 * weekday 3-7 PM: "every 62 min from 4:15 PM", when they arrive), or at a stop not found in the timetable (NJ Transit 163S). Each entry is also
 * in scripts/audit/codeExceptions.ts. The list goes when CIV-7068 reads such lines at a stop where people board.
 */
export const NO_STRETCH_LINE_CARDS: ReadonlySet<string> = new Set([
  'njt::137::0|Weekday|evening', 'njt::163S::1|Weekday|late', 'omniride::563::1|Weekday|pmPeak', 'omniride::612::1|Weekday|evening', 'omniride::612::1|Weekday|pmPeak',
  'pvpta::Green::1|Weekday|amPeak', 'samtrans::138::0|Saturday|pmPeak', 'samtrans::138::0|Weekday|pmPeak', 'the-rapid::0::1|Weekday|evening',
  'vta::Green Line::0|Saturday|late', 'vta::Green Line::0|Sunday|late',
]);

/** Whether a direction of the route's card, by one of its rows, is on that list in the period. The route is the card's own: a row can be a sister route's (163S shows the 163's). */
export const hasNoStretchLine = (routeShortName: string | null | undefined, row: { agencySlug?: string; directionId?: number | string | null; day?: string } | undefined, period: TimePeriod): boolean =>
  !!row && NO_STRETCH_LINE_CARDS.has(`${row.agencySlug}::${routeShortName}::${row.directionId}|${row.day}|${period}`);

/**
 * CIV-6775 (Strategy, 2026-12-25): whether a Shared stretch line gives a wait for a part of the day whose first or last clock hour has no bus at
 * the stop it is read at, without saying so (Omaha 4, Saturday evening: "every 31 min, with one 60 min gap", the last bus at 9:32 PM). Words
 * with "until" say the end; words with "from", or with an earlier bus's time, say the start. A line the card had before the trip counts
 * keeps its place (CIV-6874 settles those), so this is asked only of a new one.
 */
export const hidesQuietEdge = (line: { edgeText?: string; irregular?: unknown }, row: ShapeProperties | undefined, period: TimePeriod): boolean => {
  const byHour = row && directionStretch(row)?.departuresByHour as Record<string, number> | undefined;
  if (!byHour || line.irregular || period === 'all') return false;
  const runs = (hour: number) => (byHour[hour] ?? 0) > 0 || (hour >= 24 && (byHour[hour - 24] ?? 0) > 0);
  const { start, end } = PERIOD_MINUTES[period];
  const words = line.edgeText ?? '';
  return (!runs(start / 60) && !/\bfrom\b|\bAt\b/.test(words)) || (!runs(end / 60 - 1) && !/\buntil\b/.test(words));
};

/**
 * CIV-7226 (Strategy, 2026-12-24): cards whose new Shared stretch line would give a wait between mostly another route's buses, listed on the card
 * with its own: the stretch's stop has more buses in that part of the day than the whole route runs (Golden Gate 172X, weekday 3-7 PM: "every 28
 * min", 2 of its own). Only the line is left out; the rows keep their own words. A route name that Champaign gives several routes of a day
 * carries the route's id too. Each entry is also in scripts/audit/codeExceptions.ts. The list goes when CIV-7226 counts only the route's own buses.
 */
export const OTHER_ROUTES_BUSES_CARDS: ReadonlySet<string> = new Set([
  'bloomington::9L::1|Weekday|amPeak', 'cta::53A::0|Saturday|late', 'cta::53A::0|Sunday|late', 'exo-terrebonne::25::1|Weekday|evening', 'goldengate::172X::0|Weekday|pmPeak',
  'mtd-champaign::100 YELLOW LATE NIGHT SUNDAY::0|Sunday|pmPeak', 'mtd-champaign::100 YELLOW LATE NIGHT SUNDAY::1|Sunday|pmPeak', 'mtd-champaign::100 YELLOW SATURDAY::0|Saturday|late',
  'mtd-champaign::3 LAVENDER+LAVENDER ALT::0|Weekday|midday', 'mtd-champaign::3 LAVENDER+LAVENDER ALT::1|Weekday|midday', 'mtd-champaign::50 GREEN LATE NIGHT::1|Weekday|evening',
  'mtd-champaign::50 GREEN SATURDAY::0|Saturday|evening', 'mtd-champaign::50 GREENHOPPER EVENING SATURDAY::0|Saturday|pmPeak', 'omniride::563::0|Weekday|amPeak',
  'stlevis::34E::1|Weekday|pmPeak', 'vctc::80X::0|Weekday|amPeak', 'victoria::21N::0|Saturday|evening', 'victoria::21N::0|Sunday|evening', 'victoria::72A::0|Saturday|amPeak',
  'west-kootenay::2R::1|Weekday|midday',
]);

/**
 * Whether a direction of the route's card, by its rows, is on that list in the period. A name with route ids counts only on the card built from exactly those routes
 * (cardRoutes): a route list reads routes of one name as one card (Champaign's two Sunday 100 Yellows), where only one of the two is named.
 */
export const countsOtherRoutesBuses = (routeShortName: string | null | undefined, rows: { agencySlug?: string; directionId?: number | string | null; day?: string }[], period: TimePeriod, cardRoutes: { routeId?: string }[]): boolean => {
  const names = [routeShortName, `${routeShortName} ${[...new Set(cardRoutes.map(d => d.routeId))].sort().join('+')}`];
  return rows.some(row => names.some(route => OTHER_ROUTES_BUSES_CARDS.has(`${row.agencySlug}::${route}::${row.directionId}|${row.day}|${period}`)));
};

/**
 * CIV-6775 (Strategy, 2026-12-25): new Shared stretch lines, by name (agency::route id::direction|day|part of the day), left off because the buses at
 * the line's stop don't keep its wait (M101, weekday late: "every 10 min", with waits of 18 and 20), or half of them only arrive there (Bee-Line 45,
 * weekday midday). Only the line is left out. A card read as before the trip counts (the lists) keeps it. Each is also in scripts/audit/codeExceptions.ts.
 */
export const UNEVEN_LINE_CARDS: ReadonlySet<string> = new Set([
  'beeline::45::1|Weekday|midday', 'nyct-bus-manhattan::M101::1|Weekday|late', 'nyct-bus-manhattan::M101::1|Weekday|evening', 'nyct-subway::5::1|Weekday|pmPeak', 'nyct-subway::F::1|Weekday|amPeak',
  'thebus::4::1|Weekday|pmPeak', 'winnipeg::557::1|Weekday|amPeak',
  'cta::146::0|Weekday|amPeak', 'cta::7::0|Weekday|amPeak', 'edmonton::005::0|Weekday|amPeak', 'edmonton::005::0|Weekday|pmPeak', 'edmonton::009::1|Weekday|pmPeak',
  'edmonton::056::1|Weekday|amPeak', 'kingcountymetro::100224::1|Weekday|evening', 'mbta::7::1|Weekday|pmPeak', 'njt::239::0|Weekday|amPeak',
  'nyct-bus-bronx::BX1::0|Saturday|midday', 'nyct-bus-bronx::BX36::1|Weekday|pmPeak', 'nyct-bus-brooklyn::B46::1|Weekday|pmPeak',
  'rfta::BRT::1|Weekday|pmPeak', 'rfta::BRT::1|Saturday|pmPeak', 'rfta::BRT::1|Sunday|pmPeak', 'sfmta::14R::1|Weekday|amPeak', 'translink::6748::0|Weekday|amPeak',
  'winnipeg::FX3::0|Weekday|pmPeak', 'winnipeg::FX3::1|Weekday|pmPeak', 'winnipeg::FX4::0|Weekday|pmPeak', 'wmata::C11::1|Weekday|pmPeak',
]);
export const hasUnevenLine = (rows: readonly ShapeProperties[], period: TimePeriod): boolean =>
  rows.some(d => !d.withoutTripWords && UNEVEN_LINE_CARDS.has(`${d.agencySlug}::${d.routeId}::${d.directionId}|${d.day}|${period}`));
