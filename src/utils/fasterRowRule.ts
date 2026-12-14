/**
 * The rule for folding a route's rows into one line (Nearby routes, the search suggestions): the faster row gives the
 * number and everything read with it (a row with no number never does); "limited" and "irregular" hold only while no row
 * has a number. `hasNumber` says what counts as a number for the caller's headway (not null; below
 * HEADWAY_NO_SERVICE_FROM).
 */
export function foldFasterRow<H extends number | null>(
  existingHeadway: H,
  readingHeadway: H,
  hasNumber: (headway: H) => boolean,
): { takesReading: boolean; holdsWords: boolean } {
  const takesReading = readingHeadway != null && (existingHeadway == null || readingHeadway < existingHeadway);
  return { takesReading, holdsWords: !hasNumber(takesReading ? readingHeadway : existingHeadway) };
}
