/**
 * CIV-5609: processGtfsBuffer's first stages, named. readPreparedFeed reads the zip and readies the feed every later stage
 * reads (borrowed lines, supplemental id prefix, stop time fixes, the 0,0 stops, normalising, validation and direction-split
 * routes); stopCoordinates is its stops' positions. Moved from process-core.ts unchanged.
 */
import type { GtfsData } from '../types/gtfs.js';
import { parseGtfsZip } from './parseGtfs.js';
import { borrowShapes, readBorrowedArchive } from './borrowedShapes.js';
import { r2GetArchiveBuffer, r2ListArchive } from './r2.js';
import { prefixGtfsIds } from './supplementalIds.js';
import { mergeDirectionSplitRoutes } from './directionSplitRoutes.js';
import { applyStopTimeFixes, normalizeGtfs } from './preprocess/run.js';
import { validateGtfs, type ValidationReport } from './validation.js';
import { dropNoLocationStopTimes, placeStopsAtParent } from './noLocationStops.js';
import type { ProcessOptions } from './processTypes.js';

/** Thrown when validateGtfs reports errors and options.force is not set. */
export class GtfsValidationError extends Error {
  readonly report: ValidationReport;
  constructor(report: ValidationReport) {
    super(`GTFS validation failed with ${report.errors} error(s)`);
    this.name = 'GtfsValidationError';
    this.report = report;
  }
}

/** The feed in `buf` read and readied for processing, with its validation report and direction-split merges (both in the result); throws GtfsValidationError on validation errors unless options.force. */
export async function readPreparedFeed(buf: Buffer, onStatus?: (msg: string) => void, options?: ProcessOptions): Promise<{ gtfs: GtfsData; validation: ValidationReport; directionSplit: ReturnType<typeof mergeDirectionSplitRoutes> }> {
  let gtfs = await parseGtfsZip(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, onStatus, { keepLongShapeJumps: options?.keepLongShapeJumps, skipClusteredJumpRepair: options?.skipClusteredJumpRepair, agencySlug: options?.slug, secondsRoutes: options?.secondsRoutes });
  // CIV-4194: a feed with no shapes.txt keeps the lines of the older feed its config names, trip by matching trip.
  if (options?.borrowedShapesArchive) {
    if (gtfs.shapes.length) {
      onStatus?.(`The feed has its own route lines now; borrowedShapesArchive (${options.borrowedShapesArchive}) is no longer needed (CIV-4194).`);
    } else {
      const archive = options.readArchive ?? { get: r2GetArchiveBuffer, list: r2ListArchive };
      const { key: olderKey, buf: older } = await readBorrowedArchive(options.borrowedShapesArchive, archive.get, archive.list);
      const fromGtfs = await parseGtfsZip(older.buffer.slice(older.byteOffset, older.byteOffset + older.byteLength) as ArrayBuffer, undefined, { keepLongShapeJumps: options.keepLongShapeJumps, skipClusteredJumpRepair: options.skipClusteredJumpRepair, agencySlug: options.slug });
      const borrowed = borrowShapes(gtfs, fromGtfs);
      onStatus?.(`Kept the route lines of ${olderKey}: ${borrowed.matched} trips matched an older trip's route and stops; ${borrowed.droppedTrips.length} left out with no match${borrowed.droppedTrips.length ? ` (${borrowed.droppedTrips.slice(0, 5).join(', ')}${borrowed.droppedTrips.length > 5 ? ', ...' : ''})` : ''} (CIV-4194).`);
      gtfs = borrowed.gtfs;
    }
  }
  // A supplemental feed whose ids would collide with the main feed's (NJ Transit rail): see supplementalIds.ts.
  if (options?.idPrefix) gtfs = prefixGtfsIds(gtfs, options.idPrefix);
  // CIV-4521: the agency's stop time fixes once, here, so the 0,0 step below and everything after read the same fixed times.
  gtfs = applyStopTimeFixes(gtfs, options?.stopTimeFixes, onStatus);
  // CIV-3558: stop times at a stop placed at 0,0 are left out before anything reads them (headsigns from the last stop, directions, shapes, counts) (noLocationStops.ts).
  const noLocation = dropNoLocationStopTimes(gtfs);
  if (noLocation.dropped > 0) {
    onStatus?.(`Left out ${noLocation.dropped} stop time(s) at ${noLocation.stopIds.length} stop(s) placed at 0,0; ${noLocation.oneTripWindows} frequency window(s) kept at one trip (CIV-3558), ${noLocation.movedWindows} moved to the first stop left (#2140).`);
    gtfs = noLocation.gtfs;
  }
  gtfs = normalizeGtfs(gtfs, options && { ...options, stopTimeFixes: undefined }, onStatus);

  const validation = validateGtfs(gtfs, options?.slug ?? 'feed');
  if (validation.errors > 0) {
    const errorIssues = validation.issues.filter(i => i.severity === 'error');
    onStatus?.(`Validation: ${validation.errors} error(s), ${validation.warnings} warning(s)`);
    for (const issue of errorIssues.slice(0, 12)) {
      onStatus?.(`  [${issue.code}] ${issue.file}: ${issue.message}`);
    }
    if (!options?.force) {
      throw new GtfsValidationError(validation);
    }
    onStatus?.('  continuing despite validation errors (--force)');
  } else if (validation.warnings > 0) {
    onStatus?.(`Validation: ${validation.warnings} warning(s)`);
  }

  // CIV-7785: a boarding area a trip names without a location takes its parent stop's. After the check, so an ordinary stop without one still fails it.
  const atParent = placeStopsAtParent(gtfs);
  if (atParent.placed.length) onStatus?.(`${atParent.placed.length} stop(s) with no location placed at their parent stop: ${atParent.placed.slice(0, 10).join(', ')} (CIV-7785).`);
  gtfs = atParent.gtfs;

  // #1285: a line the feed splits into one route per direction (BART "Yellow-S" and "Yellow-N") is
  // one route with two directions. See directionSplitRoutes.ts.
  const directionSplit = mergeDirectionSplitRoutes(gtfs);
  if (directionSplit.merged.length > 0) {
    gtfs = directionSplit.gtfs;
    onStatus?.(`Direction-split routes merged: ${directionSplit.merged.map(m => `${m.base} (${m.keptRouteId} + ${m.mergedRouteId})`).join(', ')}`);
  }
  return { gtfs, validation, directionSplit };
}

/** Each stop's position, for stops with a finite latitude and longitude. */
export function stopCoordinates(gtfs: GtfsData): Map<string, { lat: number; lon: number }> {
  const stopsById = new Map<string, { lat: number; lon: number }>();
  for (const stop of gtfs.stops ?? []) {
    const lat = parseFloat(stop.stop_lat);
    const lon = parseFloat(stop.stop_lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      stopsById.set(stop.stop_id, { lat, lon });
    }
  }
  return stopsById;
}
