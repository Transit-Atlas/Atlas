/**
 * CIV-6415: a rebuild reads each agency's newest archived zip. When that zip fails GTFS validation and is not the zip the
 * live map was built from (lastRawArchiveKey), the agency is refused, as the gate refuses a bad feed: nothing is written
 * and its live data stays. Before, it counted as failed, and one bad upload ended every dry run and full rebuild with
 * "FATAL: 1 agencies failed" (TTC, December 18-20: a zip of S1000546 with one stop missing its coordinates, which the
 * weekly refresh had already held). The live zip failing validation is still a failure: that is a code problem.
 */
export function invalidNewerArchiveReason(
  error: unknown,
  sourceKey: string | null | undefined,
  lastRawArchiveKey: string | null | undefined,
): string | null {
  if (!(error instanceof Error) || error.name !== 'GtfsValidationError') return null;
  if (!sourceKey || !lastRawArchiveKey) return null;
  const stem = sourceKey.slice(sourceKey.lastIndexOf('/') + 1).replace(/\.zip$/, '');
  if (stem === lastRawArchiveKey) return null;
  return `the newest archived zip (${stem}) fails GTFS validation; the live data from ${lastRawArchiveKey} stays (${error.message})`;
}
