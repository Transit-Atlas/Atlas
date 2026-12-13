/**
 * CIV-4022: a stop named as a layover ("Cahuenga / Yucca Layover", "Division 13 Layover"). With an agency's lastOpenStopNames
 * setting, such a stop never names a trip, a row's start or a row's end (pipeline/lastOpenStop.ts). One test for the pipeline
 * and the MCP.
 */
export const isLayoverName = (name: string | null | undefined): boolean => /\blayover\b/i.test(name ?? '');

/**
 * CIV-4954: the first stop of a list that riders can use by name: the first not named as a layover where the agency skips them,
 * else the first. LA Metro 40 toward Redondo Beach leaves "Division 13 Layover", then Patsaouras Transit Plaza: it starts at
 * Patsaouras. A list made only of layovers keeps its first.
 */
export function firstRiderStop<T>(stops: readonly T[], nameOf: (stop: T) => string | null | undefined, skipLayovers: boolean): T | undefined {
  if (!skipLayovers) return stops[0];
  return stops.find(s => !isLayoverName(nameOf(s))) ?? stops[0];
}

/** CIV-4954: the last stop riders can use by name, as firstRiderStop reads the first. */
export function lastRiderStop<T>(stops: readonly T[], nameOf: (stop: T) => string | null | undefined, skipLayovers: boolean): T | undefined {
  return firstRiderStop([...stops].reverse(), nameOf, skipLayovers);
}
