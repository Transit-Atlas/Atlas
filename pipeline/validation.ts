/**
 * GTFS Spec Validation Engine
 * 
 * Validates a GTFS feed against the official GTFS Schedule Reference spec.
 * Runs as a pre-analysis check to surface data quality issues before
 * they corrupt downstream analysis.
 * 
 * Reference: https://gtfs.org/schedule/reference/
 */

import { GtfsData } from '../types/gtfs';
import { flagSuspiciousTrips, TRIP_FLAG_CODES, type TripFlagRule } from './tripFlags';

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
    severity: ValidationSeverity;
    code: string;
    file: string;
    field?: string;
    message: string;
    count?: number;      // How many records are affected
    examples?: string[]; // Sample IDs for debugging
}

export interface ValidationReport {
    feedName: string;
    timestamp: string;
    totalIssues: number;
    errors: number;
    warnings: number;
    infos: number;
    issues: ValidationIssue[];
    /** CIV-7339: the rows at a stop with no time. W030 also counts an on-demand zone's rows, which have no stop. */
    blankTimesAtStops: number;
    summary: {
        routes: number;
        trips: number;
        stops: number;
        stopTimes: number;
        calendarEntries: number;
        calendarDates: number;
        shapes: number;
    };
}

/** CIV-3680: a stop's coordinates must lie on the globe. */
const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

// --- Required fields per GTFS spec ---

const REQUIRED_ROUTE_FIELDS = ['route_id', 'route_type'] as const;
const REQUIRED_TRIP_FIELDS = ['route_id', 'service_id', 'trip_id'] as const;
/** stop_id only — name/lat/lon are conditionally required by location_type (GTFS). */
const REQUIRED_STOP_FIELDS = ['stop_id'] as const;
/** stop_id is checked separately — GTFS-Flex may use location_id instead. */
const REQUIRED_STOP_TIME_FIELDS = ['trip_id', 'stop_sequence'] as const;
/**
 * location_type 3 (generic node) and 4 (boarding area) may omit stop_name and
 * stop_lat/stop_lon. MBTA pathway graph nodes do this extensively; requiring
 * coords there hard-fails process and causes weekly refresh to soft-skip MBTA.
 * Spec: https://gtfs.org/schedule/reference/#stopstxt
 */
function stopRequiresNameAndCoords(locationType: string | undefined): boolean {
    const t = (locationType ?? '0').trim();
    return t === '' || t === '0' || t === '1' || t === '2';
}
const REQUIRED_CALENDAR_FIELDS = [
    'service_id', 'monday', 'tuesday', 'wednesday', 'thursday',
    'friday', 'saturday', 'sunday', 'start_date', 'end_date'
] as const;

/**
 * Returns true if the route_type string is a valid GTFS route type.
 * Covers both the 8 base types (0–7, 11, 12) and the full HVT extended
 * type spec (100–1799) as published at https://developers.google.com/transit/gtfs/reference/extended-route-types
 */
function isValidRouteType(routeType: string): boolean {
    const baseTypes = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '11', '12']);
    if (baseTypes.has(routeType)) return true;
    const n = parseInt(routeType);
    if (Number.isNaN(n)) return false;
    // HVT extended ranges: 100–1799
    return n >= 100 && n <= 1799;
}

/** CIV-7339: whether the feed leaves any bus's time at a stop blank, so the stop's times can miss buses. */
export const leavesTimesBlank = (report: Pick<ValidationReport, 'blankTimesAtStops'>): boolean => report.blankTimesAtStops > 0;

/**
 * Validate a parsed GTFS dataset and return a structured report.
 */
export function validateGtfs(gtfs: GtfsData, feedName: string = 'Uploaded Feed'): ValidationReport {
    const issues: ValidationIssue[] = [];

    // --- File presence checks ---
    if (!gtfs.routes || gtfs.routes.length === 0) {
        issues.push({
            severity: 'error', code: 'E001', file: 'routes.txt',
            message: 'Required file routes.txt is missing or empty.',
        });
    }
    if (!gtfs.trips || gtfs.trips.length === 0) {
        issues.push({
            severity: 'error', code: 'E002', file: 'trips.txt',
            message: 'Required file trips.txt is missing or empty.',
        });
    }
    if (!gtfs.stops || gtfs.stops.length === 0) {
        issues.push({
            severity: 'error', code: 'E003', file: 'stops.txt',
            message: 'Required file stops.txt is missing or empty.',
        });
    }
    if (!gtfs.stopTimes || gtfs.stopTimes.length === 0) {
        issues.push({
            severity: 'error', code: 'E004', file: 'stop_times.txt',
            message: 'Required file stop_times.txt is missing or empty.',
        });
    }
    if ((!gtfs.calendar || gtfs.calendar.length === 0) && (!gtfs.calendarDates || gtfs.calendarDates.length === 0)) {
        issues.push({
            severity: 'error', code: 'E005', file: 'calendar.txt / calendar_dates.txt',
            message: 'Feed must contain at least one of calendar.txt or calendar_dates.txt.',
        });
    }
    if (!gtfs.shapes || gtfs.shapes.length === 0) {
        issues.push({
            severity: 'warning', code: 'W001', file: 'shapes.txt',
            message: 'shapes.txt is missing — route geometries will fall back to stop-to-stop straight lines.',
        });
    }

    // --- Required field checks ---
    if (gtfs.routes?.length) {
        validateRequiredFields(gtfs.routes, REQUIRED_ROUTE_FIELDS, 'routes.txt', 'route_id', issues);
    }
    if (gtfs.trips?.length) {
        validateRequiredFields(gtfs.trips, REQUIRED_TRIP_FIELDS, 'trips.txt', 'trip_id', issues);
    }
    if (gtfs.stops?.length) {
        validateRequiredFields(gtfs.stops, REQUIRED_STOP_FIELDS, 'stops.txt', 'stop_id', issues);

        const needsName = gtfs.stops.filter(s =>
            stopRequiresNameAndCoords(s.location_type)
            && (s.stop_name === undefined || s.stop_name === null || String(s.stop_name).trim() === ''),
        );
        if (needsName.length > 0) {
            issues.push({
                severity: 'error',
                code: 'E040_stop_name',
                file: 'stops.txt',
                field: 'stop_name',
                message: `${needsName.length} records in stops.txt are missing required field "stop_name".`,
                count: needsName.length,
                examples: needsName.slice(0, 5).map(s => s.stop_id),
            });
        }

        for (const field of ['stop_lat', 'stop_lon'] as const) {
            const missing = gtfs.stops.filter(s =>
                stopRequiresNameAndCoords(s.location_type)
                && (s[field] === undefined || s[field] === null || String(s[field]).trim() === ''),
            );
            if (missing.length > 0) {
                issues.push({
                    severity: 'error',
                    code: `E040_${field}`,
                    file: 'stops.txt',
                    field,
                    message: `${missing.length} records in stops.txt are missing required field "${field}".`,
                    count: missing.length,
                    examples: missing.slice(0, 5).map(s => s.stop_id),
                });
            }
        }
    }
    if (gtfs.stopTimes?.length) {
        validateRequiredFields(gtfs.stopTimes, REQUIRED_STOP_TIME_FIELDS, 'stop_times.txt', 'trip_id', issues);
        // stop_id is required for fixed-route stop_times; GTFS-Flex zone rows may set
        // location_id instead (no stop_id). Atlas can't map flex zones yet, so those
        // rows only warn — they produce no usable fixed-route features either way.
        // Cascades East Transit: 34/6931 stop_times are flex-only (empty stop_id +
        // location_id); treating that as E040 blocked weekly refresh soft-skip forever.
        const missingStopId = gtfs.stopTimes.filter(st =>
            st.stop_id === undefined || st.stop_id === null || String(st.stop_id).trim() === '',
        );
        if (missingStopId.length > 0) {
            const flexRows = missingStopId.filter(st =>
                st.location_id !== undefined && st.location_id !== null && String(st.location_id).trim() !== '',
            );
            const hard = missingStopId.filter(st =>
                st.location_id === undefined || st.location_id === null || String(st.location_id).trim() === '',
            );
            if (flexRows.length > 0) {
                issues.push({
                    severity: 'warning',
                    code: 'W032',
                    file: 'stop_times.txt',
                    field: 'stop_id',
                    message: `${flexRows.length} stop_times use location_id (GTFS-Flex) without stop_id — skipped for fixed-route analysis.`,
                    count: flexRows.length,
                    examples: flexRows.slice(0, 5).map(st =>
                        `trip ${st.trip_id}, location ${st.location_id}`,
                    ),
                });
            }
            if (hard.length > 0) {
                issues.push({
                    severity: 'error',
                    code: 'E040_stop_id',
                    file: 'stop_times.txt',
                    field: 'stop_id',
                    message: `${hard.length} records in stop_times.txt are missing required field "stop_id".`,
                    count: hard.length,
                    examples: hard.slice(0, 5).map(st => String(st.trip_id || 'unknown')),
                });
            }
        }
    }
    if (gtfs.calendar?.length) {
        validateRequiredFields(gtfs.calendar, REQUIRED_CALENDAR_FIELDS, 'calendar.txt', 'service_id', issues);
    }

    // --- Referential integrity checks ---
    if (gtfs.routes?.length && gtfs.trips?.length) {
        const routeIds = new Set(gtfs.routes.map(r => r.route_id));
        const orphanedTrips = gtfs.trips.filter(t => !routeIds.has(t.route_id));
        if (orphanedTrips.length > 0) {
            issues.push({
                severity: 'error', code: 'E010', file: 'trips.txt', field: 'route_id',
                message: `${orphanedTrips.length} trips reference route_ids that don't exist in routes.txt.`,
                count: orphanedTrips.length,
                examples: orphanedTrips.slice(0, 5).map(t => t.trip_id),
            });
        }
    }

    if (gtfs.trips?.length && (gtfs.calendar?.length || gtfs.calendarDates?.length)) {
        const serviceIds = new Set((gtfs.calendar ?? []).map(c => c.service_id));
        // Also include calendar_dates service_ids
        if (gtfs.calendarDates?.length) {
            for (const cd of gtfs.calendarDates) {
                serviceIds.add(cd.service_id);
            }
        }
        const orphanedTrips = gtfs.trips.filter(t => !serviceIds.has(t.service_id));
        if (orphanedTrips.length > 0) {
            issues.push({
                severity: 'warning', code: 'W010', file: 'trips.txt', field: 'service_id',
                message: `${orphanedTrips.length} trips reference service_ids not found in calendar.txt or calendar_dates.txt.`,
                count: orphanedTrips.length,
                examples: orphanedTrips.slice(0, 5).map(t => `${t.trip_id} (service: ${t.service_id})`),
            });
        }
    }

    if (gtfs.stopTimes?.length && gtfs.trips?.length) {
        const tripIds = new Set(gtfs.trips.map(t => t.trip_id));
        const orphanedStopTimes = gtfs.stopTimes.filter(st => !tripIds.has(st.trip_id));
        if (orphanedStopTimes.length > 0) {
            issues.push({
                severity: 'warning', code: 'W011', file: 'stop_times.txt', field: 'trip_id',
                message: `${orphanedStopTimes.length} stop_times reference trip_ids not found in trips.txt.`,
                count: orphanedStopTimes.length,
                examples: [...new Set(orphanedStopTimes.slice(0, 5).map(st => st.trip_id))],
            });
        }
    }

    if (gtfs.stopTimes?.length && gtfs.stops?.length) {
        const stopIds = new Set(gtfs.stops.map(s => s.stop_id));
        const orphanedStopTimes = gtfs.stopTimes.filter(st => !stopIds.has(st.stop_id));
        if (orphanedStopTimes.length > 0) {
            issues.push({
                severity: 'warning', code: 'W012', file: 'stop_times.txt', field: 'stop_id',
                message: `${orphanedStopTimes.length} stop_times reference stop_ids not found in stops.txt.`,
                count: orphanedStopTimes.length,
                examples: [...new Set(orphanedStopTimes.slice(0, 5).map(st => st.stop_id))],
            });
        }
    }

    // --- Data quality checks ---

    // Invalid coordinates (only for location types that require coords, or when coords are present)
    if (gtfs.stops?.length) {
        const badCoords = gtfs.stops.filter(s => {
            const latRaw = s.stop_lat != null ? String(s.stop_lat).trim() : '';
            const lonRaw = s.stop_lon != null ? String(s.stop_lon).trim() : '';
            const requires = stopRequiresNameAndCoords(s.location_type);
            // GTFS reference, stops.txt: stop_lat and stop_lon are "Conditionally Required: Required for locations which are
            // stops (location_type=0), stations (location_type=1) or entrances/exits (location_type=2). Optional for locations
            // which are generic nodes (location_type=3) or boarding areas (location_type=4)." No route reads those rows' points,
            // so their coordinates are not checked (TTC's generic node 104027 had stop_lat -2E-06 and no stop_lon).
            if (!requires) return false;
            const lat = parseFloat(latRaw);
            const lon = parseFloat(lonRaw);
            return isNaN(lat) || isNaN(lon) || lat < -MAX_LATITUDE || lat > MAX_LATITUDE || lon < -MAX_LONGITUDE || lon > MAX_LONGITUDE;
        });
        if (badCoords.length > 0) {
            issues.push({
                severity: 'error', code: 'E020', file: 'stops.txt', field: 'stop_lat/stop_lon',
                message: `${badCoords.length} stops have invalid or out-of-range coordinates.`,
                count: badCoords.length,
                examples: badCoords.slice(0, 5).map(s => `${s.stop_id} (${s.stop_lat}, ${s.stop_lon})`),
            });
        }

        // Stops at (0, 0) — common data error (skip empty optional coords)
        const nullIsland = gtfs.stops.filter(s => {
            const latRaw = s.stop_lat != null ? String(s.stop_lat).trim() : '';
            const lonRaw = s.stop_lon != null ? String(s.stop_lon).trim() : '';
            if (latRaw === '' || lonRaw === '') return false;
            return parseFloat(latRaw) === 0 && parseFloat(lonRaw) === 0;
        });
        if (nullIsland.length > 0) {
            issues.push({
                severity: 'warning', code: 'W020', file: 'stops.txt', field: 'stop_lat/stop_lon',
                message: `${nullIsland.length} stops are located at (0, 0) — "Null Island". Likely a data error.`,
                count: nullIsland.length,
                examples: nullIsland.slice(0, 5).map(s => s.stop_id),
            });
        }
    }

    // Invalid route_type values
    if (gtfs.routes?.length) {
        const invalidTypes = gtfs.routes.filter(r => !isValidRouteType(r.route_type));
        if (invalidTypes.length > 0) {
            issues.push({
                severity: 'warning', code: 'W021', file: 'routes.txt', field: 'route_type',
                message: `${invalidTypes.length} routes have non-standard route_type values.`,
                count: invalidTypes.length,
                examples: invalidTypes.slice(0, 5).map(r => `${r.route_id} (type: ${r.route_type})`),
            });
        }
    }

    // Duplicate IDs
    if (gtfs.routes?.length) {
        const dupes = findDuplicates(gtfs.routes.map(r => r.route_id));
        if (dupes.length > 0) {
            issues.push({
                severity: 'error', code: 'E030', file: 'routes.txt', field: 'route_id',
                message: `${dupes.length} duplicate route_id values found.`,
                count: dupes.length,
                examples: dupes.slice(0, 5),
            });
        }
    }

    if (gtfs.stops?.length) {
        const dupes = findDuplicates(gtfs.stops.map(s => s.stop_id));
        if (dupes.length > 0) {
            issues.push({
                severity: 'error', code: 'E031', file: 'stops.txt', field: 'stop_id',
                message: `${dupes.length} duplicate stop_id values found.`,
                count: dupes.length,
                examples: dupes.slice(0, 5),
            });
        }
    }

    if (gtfs.trips?.length) {
        const dupes = findDuplicates(gtfs.trips.map(t => t.trip_id));
        if (dupes.length > 0) {
            // Warning, not error: process-core / maps keyed by trip_id already keep one
            // row per id (later wins). Treating this as a hard fail soft-skipped productive
            // feeds like Valley Metro Roanoke (1 exact-duplicate trip_id in an otherwise
            // valid schedule) while the pipeline would have continued fine.
            issues.push({
                severity: 'warning', code: 'E032', file: 'trips.txt', field: 'trip_id',
                message: `${dupes.length} duplicate trip_id values found — later rows win; each trip_id should be unique.`,
                count: dupes.length,
                examples: dupes.slice(0, 5),
            });
        }
    }

    // Missing departure/arrival times in stop_times
    let blankTimesAtStops = 0;
    if (gtfs.stopTimes?.length) {
        const missingTimes = gtfs.stopTimes.filter(st =>
            (!st.departure_time || st.departure_time.trim() === '') &&
            (!st.arrival_time || st.arrival_time.trim() === '')
        );
        blankTimesAtStops = missingTimes.filter(st => st.stop_id?.trim()).length;
        if (missingTimes.length > 0) {
            issues.push({
                severity: 'warning', code: 'W030', file: 'stop_times.txt', field: 'departure_time/arrival_time',
                message: `${missingTimes.length} stop_times are missing both departure and arrival times.`,
                count: missingTimes.length,
                examples: missingTimes.slice(0, 5).map(st => `trip ${st.trip_id}, seq ${st.stop_sequence}`),
            });
        }
    }

    // Trips with no stop_times
    if (gtfs.trips?.length && gtfs.stopTimes?.length) {
        const tripsWithStops = new Set(gtfs.stopTimes.map(st => st.trip_id));
        const emptyTrips = gtfs.trips.filter(t => !tripsWithStops.has(t.trip_id));
        if (emptyTrips.length > 0) {
            issues.push({
                severity: 'warning', code: 'W031', file: 'trips.txt',
                message: `${emptyTrips.length} trips have no entries in stop_times.txt and will be excluded from analysis.`,
                count: emptyTrips.length,
                examples: emptyTrips.slice(0, 5).map(t => t.trip_id),
            });
        }
    }

    // Routes with no trips
    if (gtfs.routes?.length && gtfs.trips?.length) {
        const routesWithTrips = new Set(gtfs.trips.map(t => t.route_id));
        const emptyRoutes = gtfs.routes.filter(r => !routesWithTrips.has(r.route_id));
        if (emptyRoutes.length > 0) {
            issues.push({
                severity: 'info', code: 'I001', file: 'routes.txt',
                message: `${emptyRoutes.length} routes have no trips defined and will appear empty in analysis.`,
                count: emptyRoutes.length,
                examples: emptyRoutes.slice(0, 5).map(r => `${r.route_id} (${r.route_short_name || r.route_long_name || 'unnamed'})`),
            });
        }
    }

    // --- Suspicious trips (CIV-3299, CIV-3304): flags for a person to compare with the agency's published timetable.
    // Warnings only, one per rule, with the evidence as examples. Never errors and never "confirmed", so nothing here
    // changes what blocks a release.
    if (gtfs.trips?.length && gtfs.stopTimes?.length) {
        const byRule = new Map<TripFlagRule, string[]>();
        for (const f of flagSuspiciousTrips({ trips: gtfs.trips, stopTimes: gtfs.stopTimes, stops: gtfs.stops ?? [], routes: gtfs.routes, frequencies: gtfs.frequencies, calendar: gtfs.calendar, calendarDates: gtfs.calendarDates })) {
            let list = byRule.get(f.rule);
            if (!list) byRule.set(f.rule, (list = []));
            list.push(f.evidence);
        }
        for (const [rule, evidence] of byRule) {
            issues.push({
                severity: 'warning', code: TRIP_FLAG_CODES[rule], file: 'stop_times.txt',
                message: `${evidence.length} trip ${evidence.length === 1 ? 'time looks' : 'times look'} suspicious (${rule}). Not confirmed: compare with the agency's published timetable.`,
                count: evidence.length,
                examples: evidence.slice(0, 5),
            });
        }
    }

    // --- Summary ---
    const errors = issues.filter(i => i.severity === 'error').length;
    const warnings = issues.filter(i => i.severity === 'warning').length;
    const infos = issues.filter(i => i.severity === 'info').length;

    return {
        feedName,
        timestamp: new Date().toISOString(),
        totalIssues: issues.length,
        errors,
        warnings,
        infos,
        issues,
        blankTimesAtStops,
        summary: {
            routes: gtfs.routes?.length || 0,
            trips: gtfs.trips?.length || 0,
            stops: gtfs.stops?.length || 0,
            stopTimes: gtfs.stopTimes?.length || 0,
            calendarEntries: gtfs.calendar?.length || 0,
            calendarDates: gtfs.calendarDates?.length || 0,
            shapes: gtfs.shapes?.length || 0,
        },
    };
}

// --- Helpers ---

function validateRequiredFields<T extends Record<string, any>>(
    records: T[],
    requiredFields: readonly string[],
    filename: string,
    idField: string,
    issues: ValidationIssue[]
): void {
    for (const field of requiredFields) {
        const missing = records.filter(r =>
            r[field] === undefined || r[field] === null || String(r[field]).trim() === ''
        );
        if (missing.length > 0) {
            issues.push({
                severity: 'error',
                code: `E040_${field}`,
                file: filename,
                field,
                message: `${missing.length} records in ${filename} are missing required field "${field}".`,
                count: missing.length,
                examples: missing.slice(0, 5).map(r => String(r[idField] || 'unknown')),
            });
        }
    }
}

function findDuplicates(ids: string[]): string[] {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const id of ids) {
        if (seen.has(id)) dupes.add(id);
        seen.add(id);
    }
    return [...dupes];
}

/** CIV-3620 (#2047): one log line per error in a report (code, file, message, up to 3 example ids), for the refresh log. */
export function validationErrorLines(report: Pick<ValidationReport, 'issues'>): string[] {
    return report.issues
        .filter(i => i.severity === 'error')
        .map(i => `${i.code} ${i.file}${i.field ? `.${i.field}` : ''}: ${i.message}${i.examples?.length ? ` (e.g. ${i.examples.slice(0, 3).join(', ')})` : ''}`);
}
