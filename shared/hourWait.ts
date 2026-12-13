/**
 * CIV-4259 (refactor, CIV-3534): an hour's trip count as the minutes between trips (60 / trips), the one place the
 * expression is written. A guard (src/utils/__tests__/hourWaitGuard.test.ts) keeps copies from coming back.
 */
export const minutesPerTrip = (trips: number): number => 60 / trips;
