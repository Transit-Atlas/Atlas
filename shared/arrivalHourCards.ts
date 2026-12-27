/**
 * The one list of routes and cards whose hours in the data are when a bus arrives, not when it leaves (#2252). All of it goes when CIV-7139
 * brings the leaving hours. Each entry is also in scripts/audit/codeExceptions.ts.
 */

/**
 * Routes (agency::route id) whose rows give the whole part of the day, never hours (Strategy, 2026-12-24, #2252): the hours in the data are when
 * their buses reach the last stop or finish a loop, and arriveOnlyStops doesn't mark it (IndiGO 6 to Walmart, weekday midday: "from 9 AM–2 PM", leaving
 * 10:13 and 14:13). Read against their timetables; by route, so a schedule change can't bring one back. Goes when CIV-7139 brings the leaving hours.
 */
export const HOURS_ARE_ARRIVALS_ROUTES: ReadonlySet<string> = new Set([
  'broome::35', 'broome::51', 'bts-or::74848', 'butler-county-rta::6734', 'fact::601', 'fresno-rural::6316', 'indigo::6', 'kitsaptransit::401', 'mbta::Boat-F2H', 'mbta::Boat-Lynn', 'nice::n35',
  'vvta::141355',
]);

/**
 * Rows (agency::route id::direction|day|part of the day) whose trip count is wrong for the same reason: the Lynn ferry to Long Wharf leaves at
 * 5:00 and 6:30 PM on weekdays, and the 6:30 arrives after 7, so the data counts 1 from 3 to 7 PM. Such a row reads as it did before trip counts.
 */
export const COUNTS_BY_ARRIVAL_ROWS: ReadonlySet<string> = new Set(['mbta::Boat-Lynn::1|Weekday|pmPeak']);
