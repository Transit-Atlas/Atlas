import './pipelineTimeZone.js';
import JSZip from 'jszip';
import Papa from 'papaparse';
import { StringDecoder } from 'node:string_decoder';
import { GtfsData, GtfsShape, GtfsCalendar, GtfsCalendarDate, GtfsStopTime, ShapeAnomaly } from '../types/gtfs';
import { haversineDistance, bearing, bearingDiff } from './utils.js';
import { dayNumber } from './service-days/days.js';
import { orderTripStops } from './tripStopOrder.js';
import { EARTH_RADIUS_M } from '../shared/rules/limits.js';

/**
 * Parse a CSV string into an array of typed objects.
 */
export const parseCsv = <T>(text: string): T[] => parseCsvResult<T>(text).rows;

/** parseCsv's rows plus the parser's row errors, for a validator that must refuse a malformed file (CIV-5850). */
export const parseCsvResult = <T>(text: string): { rows: T[]; errors: string[] } => {
    const result = Papa.parse(text, csvConfig);
    return { rows: result.data as T[], errors: result.errors.map(e => (e.row != null ? `row ${e.row + 1}: ${e.message}` : e.message)) };
};

/**
 * CIV-5850: a CSV with no header row, as arrays of fields, read in parseCsv's dialect (values trimmed, blank lines
 * skipped; quoted commas, doubled quotes and newlines kept). For files whose header the caller matches itself.
 * Keep it: only the population study in Transit-Atlas/Atlas-Population reads it (populationStudyReads-5836.test.ts).
 */
export const parseCsvRecords = (text: string): string[][] =>
    Papa.parse<string[]>(text, { skipEmptyLines: csvConfig.skipEmptyLines, transform: csvConfig.transform }).data;

/**
 * CIV-5850: the first data row of a CSV text, parsed by parseCsv above, so quoted headers, commas inside
 * quoted values and doubled quotes are read as the CSV actually says. Null for empty or header-only text.
 */
export const parseCsvFirstRow = (text: string): Record<string, string> | null =>
    parseCsv<Record<string, string>>(text)[0] ?? null;

/** One text file this big (bytes once unzipped) is parsed as a stream: V8 cannot hold a string over ~512 MB (CIV-114). */
export const STREAM_PARSE_MIN_BYTES = 128 * 1024 * 1024;

// Strip surrounding quotes and leading BOM from header names (agencies wrap headers in quotes or emit a UTF-8 BOM,
// which otherwise makes every field lookup return undefined silently).
const csvConfig = {
    header: true,
    skipEmptyLines: 'greedy' as const,
    transform: (value: string) => value.trim(),
    transformHeader: (header: string) => header.trim().replace(/^\uFEFF/, '').replace(/^"|"$/g, ''),
};

/**
 * Same rows as parseCsv, read from a stream of bytes in chunks so the whole file is never one string
 * (BODS South West stop_times.txt is ~1.3 GB, CIV-114). Rows arrive one at a time from Papa's streaming parser.
 */
export const parseCsvStream = <T>(source: NodeJS.ReadableStream): Promise<T[]> => new Promise((resolve, reject) => {
    const rows: T[] = [];
    const parser = Papa.parse(Papa.NODE_STREAM_INPUT as any, csvConfig as any) as unknown as NodeJS.ReadWriteStream;
    parser.on('data', (row: T) => { rows.push(row); });
    parser.on('error', reject);
    source.on('error', reject);
    parser.on('end', () => resolve(rows));
    // Decode whole UTF-8 characters per chunk (a chunk can end mid-character).
    const decoder = new StringDecoder('utf8');
    source.on('data', (chunk: Buffer | string) => {
        const text = typeof chunk === 'string' ? chunk : decoder.write(chunk);
        if (text && !parser.write(text)) {
            (source as any).pause();
            parser.once('drain', () => (source as any).resume());
        }
    });
    source.on('end', () => { const rest = decoder.end(); if (rest) parser.write(rest); parser.end(); });
});

/**
 * A long step is only read as corruption when the line turns back on itself at it.
 * Guadalajara T14B r1/r2 (#219, #244) jump 16.7 km with a 162-170 degree reversal on
 * the way in or out; real rural highway steps (Powell River 6.4 km, Chatham-Kent,
 * Prince George, Nashville) bend 0-76 degrees. Bend = change of direction: 0 is
 * straight on, 180 is a full reversal.
 */
const MIN_REVERSAL_BEND_DEG = 100;
/**
 * Direction of travel into / out of a long step is measured over at least this far from the
 * step's end (not from the single next segment), so a one-point GPS kink next to the step
 * cannot fake a reversal (emta 10311 read 101 degrees off one wiggle on a smooth route).
 */
const MIN_DIRECTION_SPAN_M = 100;
/** Points closer than this to the step's end are too close to give a direction at all. */
const MIN_DIRECTION_FALLBACK_M = 5;

/**
 * Compass direction of travel next to a step: from `anchor` to the first vertex at least
 * MIN_DIRECTION_SPAN_M away, walking from index `from` by `dir` (the farthest vertex of
 * at least MIN_DIRECTION_FALLBACK_M when the shape ends sooner). Returns the bearing as
 * travelled: toward the vertex for dir 1, from the vertex to the anchor for dir -1. Null if none.
 */
function neighbourBearing(points: [number, number][], anchor: [number, number], from: number, dir: 1 | -1): number | null {
    let far: [number, number] | null = null;
    for (let j = from; j >= 0 && j < points.length; j += dir) {
        const d = haversineDistance(anchor[0], anchor[1], points[j][0], points[j][1]);
        if (d >= MIN_DIRECTION_FALLBACK_M) far = points[j];
        if (d >= MIN_DIRECTION_SPAN_M) break;
    }
    if (!far) return null;
    return dir === 1
        ? bearing(anchor[0], anchor[1], far[0], far[1])
        : bearing(far[0], far[1], anchor[0], anchor[1]);
}

/**
 * A long step with no sharp bend is still cut when it "teleports": it ends back on the
 * route already drawn (within LANDING_TOLERANCE_M) but its midpoint is far from that
 * route (over MIN_TELEPORT_OFFSET_M), so it is a straight line across empty ground
 * between two points of the same path. Rennes 0061-A-1090-3801 (4.4 km step, 76 degree
 * bend, midpoint 1.1 km off the route). Real out-and-back steps along one highway
 * (Powell River, Mount Waddington, Sarnia, Laketran) keep the midpoint within 35 m.
 */
const LANDING_TOLERANCE_M = 100;
const MIN_TELEPORT_OFFSET_M = 500;

/** Shortest distance in metres from `p` to the polyline through points[0..lastIdx] (flat-earth, fine at these scales). */
function distanceToPolyline(p: [number, number], points: [number, number][], lastIdx: number): number {
    const k = Math.cos((p[0] * Math.PI) / 180);
    let best = Infinity;
    for (let j = 0; j < lastIdx; j++) {
        const ax = (points[j][1] - p[1]) * k, ay = points[j][0] - p[0];
        const dx = (points[j + 1][1] - p[1]) * k - ax, dy = points[j + 1][0] - p[0] - ay;
        const len2 = dx * dx + dy * dy;
        const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy) * (Math.PI / 180) * EARTH_RADIUS_M);
    }
    return best;
}

function teleportsOntoEarlierPath(points: [number, number][], i: number): boolean {
    const end = points[i + 1];
    if (distanceToPolyline(end, points, i) > LANDING_TOLERANCE_M) return false;
    const mid: [number, number] = [(points[i][0] + end[0]) / 2, (points[i][1] + end[1]) / 2];
    return distanceToPolyline(mid, points, i) > MIN_TELEPORT_OFFSET_M;
}

/** Length of every step in a shape, in metres. One pass serves both shape guards in groupShapes, which used to each recompute it. */
function segmentLengths(points: [number, number][]): number[] {
    const segLens: number[] = [];
    for (let i = 0; i < points.length - 1; i++) {
        segLens.push(haversineDistance(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]));
    }
    return segLens;
}

/** Middle length once sorted, as both guards have always taken it (upper median for even counts). */
function medianSegmentLength(segLens: number[]): number {
    const sorted = [...segLens].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Some feeds have a corrupted shapes.txt jump: a pair of consecutive points (after sorting
 * by shape_pt_sequence) implausibly far apart relative to the rest of the shape (Mi Transporte
 * Guadalajara T14B_r2, #219: a ~16.7 km jump on an otherwise ~50 m-spaced shape). A partial,
 * geographically coherent line beats a straight segment drawn across the whole city, so the
 * shape is cut there.
 *
 * A step is a candidate only when it is longer than 2 km and 15x the median step. A candidate
 * cuts the shape (keeping the points before it) only when one of these holds:
 *  - it is the first segment (nothing before it to judge by);
 *  - the line bends more than MIN_REVERSAL_BEND_DEG into or out of it, direction taken over at
 *    least MIN_DIRECTION_SPAN_M so one kink cannot fake a reversal;
 *  - it teleports: it ends back on the route already drawn but its midpoint is far from it.
 * A candidate that passes none of these is a real rural stretch with sparse points and is
 * kept; scanning goes on, so a later step can still cut. This never draws less than the old
 * rule (which cut at the first candidate), but a shape the old rule cut early may now be
 * cut at a later step. Shapes of an agency that opts out (keepLongShapeJumps) are exempt upstream.
 */
function truncateWithSegmentLengths(points: [number, number][], segLens: number[], median: number): [number, number][] {
    if (points.length < 4) return points;
    if (median <= 0) return points;

    const ABSOLUTE_THRESHOLD_M = 2000;
    const RELATIVE_MULTIPLE = 15;
    for (let i = 0; i < segLens.length; i++) {
        if (segLens[i] > ABSOLUTE_THRESHOLD_M && segLens[i] > median * RELATIVE_MULTIPLE) {
            const stepBearing = bearing(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
            const into = neighbourBearing(points, points[i], i - 1, -1);
            const out = neighbourBearing(points, points[i + 1], i + 2, 1);
            const reversesIn = into === null || bearingDiff(into, stepBearing) > MIN_REVERSAL_BEND_DEG;
            const reversesOut = out !== null && bearingDiff(stepBearing, out) > MIN_REVERSAL_BEND_DEG;
            if (reversesIn || reversesOut || teleportsOntoEarlierPath(points, i)) return points.slice(0, i + 1);
        }
    }
    return points;
}

export function truncateAtImplausibleJump(points: [number, number][]): [number, number][] {
    if (points.length < 4) return points;
    const segLens = segmentLengths(points);
    return truncateWithSegmentLengths(points, segLens, medianSegmentLength(segLens));
}

/**
 * Some feeds publish multiple points sharing the same shape_pt_sequence value —
 * e.g. two distinct physical paths concatenated under one shape_id with
 * independently-numbered, colliding sequences (Mi Transporte Guadalajara's
 * T14B_r1, #244: 317 of 382 distinct sequence numbers appear twice, each
 * pointing to a different location). Sorting by sequence alone interleaves
 * both paths into a single zigzag. When a sequence number has multiple
 * candidate points, keep whichever is spatially nearest the previously
 * selected point, so the result stays on one continuous path. No effect on
 * well-formed shapes, which never have duplicate sequence numbers to begin
 * with — this only changes behavior for feeds with this specific defect.
 */
export function deinterleaveDuplicateSequences(pts: { seq: number; lat: number; lon: number }[]): [number, number][] {
    return deinterleaveWithDuplicateFlag(pts).points;
}

/**
 * deinterleaveDuplicateSequences plus whether any sequence repeats, which groupShapes used to work out with its
 * own Set per shape. Sequences already in strictly increasing order need no grouping: sorted order is file
 * order and no sequence repeats, so the points pass straight through.
 */
function deinterleaveWithDuplicateFlag(pts: { seq: number; lat: number; lon: number }[]): { points: [number, number][]; hadDuplicateSequences: boolean } {
    let inOrder = true;
    for (let i = 1; i < pts.length; i++) {
        if (!(pts[i].seq > pts[i - 1].seq)) { inOrder = false; break; }
    }
    if (inOrder) return { points: pts.map(p => [p.lat, p.lon] as [number, number]), hadDuplicateSequences: false };

    const bySeq = new Map<number, { lat: number; lon: number }[]>();
    let hadDuplicateSequences = false;
    for (const p of pts) {
        if (bySeq.has(p.seq)) hadDuplicateSequences = true;
        const candidates = bySeq.get(p.seq) ?? [];
        candidates.push(p);
        bySeq.set(p.seq, candidates);
    }

    let previous: { lat: number; lon: number } | null = null;
    const points: [number, number][] = [];
    for (const seq of [...bySeq.keys()].sort((a, b) => a - b)) {
        const candidates = bySeq.get(seq)!;
        const selected: { lat: number; lon: number } = previous
            ? candidates.reduce((best, candidate) => {
                const bestDist = (best.lat - previous!.lat) ** 2 + (best.lon - previous!.lon) ** 2;
                const candidateDist = (candidate.lat - previous!.lat) ** 2 + (candidate.lon - previous!.lon) ** 2;
                return candidateDist < bestDist ? candidate : best;
            })
            : candidates[0];
        points.push([selected.lat, selected.lon]);
        previous = selected;
    }
    return { points, hadDuplicateSequences };
}

/**
 * Finds index ranges where two coherent physical sub-paths are interleaved
 * under one shape_id via unique, non-duplicate shape_pt_sequence numbers --
 * so neither truncateAtImplausibleJump (one dominant jump) nor
 * deinterleaveDuplicateSequences (tied sequence numbers) catches it. Real
 * examples (Nancy Réseau Stan): points head north for a stretch, snap back
 * to rejoin a second path heading a different direction, then snap back
 * again later -- the path direction reverses (a real Nancy example measured
 * a 174° turn at the snap), not just a long segment.
 *
 * An earlier version of this check flagged any implausibly-long segment
 * relative to the shape's median spacing. That produced heavy false positives
 * on densely-sampled feeds (e.g. Rennes, median ~11m spacing): a long-but-straight
 * segment across a bridge or open area is 8x+ the median without being corrupt
 * at all -- verified by comparing turn angles directly: real corruption showed
 * a ~174° reversal at the flagged point, while Rennes's flagged points never
 * exceeded 34°, and visually its routes traced the street grid fine. The fix
 * is to also require the flagged segment's bearing to reverse sharply relative
 * to the path's incoming direction -- a long straight segment doesn't turn,
 * a genuine interleaved sub-path does.
 *
 * Each returned [start, end] pair marks a jump FROM start TO start+1 and a
 * jump FROM end TO end+1, both anomalous -- i.e. points start+1..end are the
 * interleaved detour sitting between two points that should connect directly.
 *
 * Deliberately requires MIN_CLUSTER >= 2 reversals close together, not just one.
 * An isolated single reversal (no second one nearby) is exactly what a genuine
 * street-corner turn or terminus loop looks like too, and there's no reliable
 * way to tell them apart generally: tried gating on "does excising the point
 * shorten the path enough" (a misplaced point creates a detour; a real turn
 * doesn't), checked against live TTC/WMATA/TransLink data, and found a real TTC
 * route 101 terminus loop (into Downsview Park/Finch West stations) measuring
 * 30.6% bridge-savings -- almost indistinguishable from confirmed real isolated
 * corruption in Nancy at 33-88% savings. Too thin a margin to trust as a general
 * rule. (Nancy's isolated cases were once excised by a list keyed to shape_id;
 * the feed was republished with new ids and the list removed, #247.)
 */
function findClusteredJumpRanges(points: [number, number][]): Array<[number, number]> {
    if (points.length < 10) return [];
    const segLens = segmentLengths(points);
    return findClusteredJumpRangesWith(points, segLens, medianSegmentLength(segLens) || 1);
}

function findClusteredJumpRangesWith(points: [number, number][], segLens: number[], median: number): Array<[number, number]> {
    if (points.length < 10) return [];

    const ABSOLUTE_THRESHOLD_M = 100;
    const RELATIVE_MULTIPLE = 8;
    const TURN_THRESHOLD_DEG = 100;
    // A near-duplicate point (two points a few cm/inches apart -- common where a
    // feed snaps a shape point to a stop location) makes the incoming bearing
    // numerically meaningless, producing spurious ~180° "reversals" that are pure
    // noise, not a real turn. Found via a real TransLink shape (284016): a route
    // that's actually a straight north-south line, with one point duplicated
    // ~0.1m from its neighbor -- every known real corruption case's incoming
    // segment is 3.4m+, so this floor rejects only the noise.
    const MIN_INCOMING_SEGMENT_M = 2;
    const reversalIdxs: number[] = [];
    for (let i = 1; i < segLens.length - 1; i++) {
        if (segLens[i] <= ABSOLUTE_THRESHOLD_M || segLens[i] <= median * RELATIVE_MULTIPLE) continue;
        if (segLens[i - 1] <= MIN_INCOMING_SEGMENT_M) continue;
        const bIn = bearing(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
        const bJump = bearing(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
        if (bearingDiff(bIn, bJump) > TURN_THRESHOLD_DEG) reversalIdxs.push(i);
    }

    const WINDOW = 20;
    const MIN_CLUSTER = 2;
    const ranges: Array<[number, number]> = [];
    let i = 0;
    while (i < reversalIdxs.length) {
        let j = i;
        while (j + 1 < reversalIdxs.length && reversalIdxs[j + 1] - reversalIdxs[i] <= WINDOW) j++;
        if (j - i + 1 >= MIN_CLUSTER) ranges.push([reversalIdxs[i], reversalIdxs[j]]);
        i = j + 1;
    }
    return ranges;
}

export function detectClusteredJumps(points: [number, number][]): boolean {
    return findClusteredJumpRanges(points).length > 0;
}

/**
 * Repairs clustered-jump corruption (see findClusteredJumpRanges) by excising
 * the interleaved detour between each pair of anomalous jumps and bridging
 * directly -- e.g. a real Nancy shape's points 283 and 285 both source an
 * anomalous jump, so points 284-285 (the detour) are removed and 283 connects
 * straight to 286. Runs iteratively (fixing one cluster can occasionally
 * surface a second, e.g. two adjacent detours near the same spot) up to a
 * small iteration cap, then self-verifies: if findClusteredJumpRanges still
 * finds something afterward, the repair is rejected and the ORIGINAL points
 * are returned unchanged with repaired=false, so a shape only ever ships
 * repaired or flagged -- never a guessed fix that might still be wrong.
 * A range where start === end - 1 represents an isolated single-point reversal
 * (see findClusteredJumpRanges) -- the same splice formula removes just that
 * one point, bridging its neighbors directly.
 * Validated against all 17 real corrupted shapes found across Nancy, Bordeaux,
 * and Rennes -- every one repairs cleanly, removing only a handful of points
 * each (avg 2-9 of several hundred).
 */
export function repairClusteredJumps(points: [number, number][]): { points: [number, number][]; repaired: boolean } {
    let current = points;
    const MAX_ITERATIONS = 5;
    for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
        const ranges = findClusteredJumpRanges(current);
        if (ranges.length === 0) break;
        const next = current.slice();
        for (const [start, end] of [...ranges].sort((a, b) => b[0] - a[0])) {
            next.splice(start + 1, end - start);
        }
        current = next;
    }
    const stillBad = findClusteredJumpRanges(current).length > 0;
    if (stillBad) return { points, repaired: false };
    return { points: current, repaired: true };
}

/**
 * Group raw shape point records into GtfsShape objects keyed by shape_id.
 * Also reports which shapes needed correction (duplicate-sequence de-interleaving
 * and/or implausible-jump truncation) so QA tooling can flag them (#219/#244 pattern).
 */
export const groupShapes = (
    parsed: any[],
    exemptShapeIds: ReadonlySet<string> = new Set(),
    options: { skipClusteredJumpRepair?: boolean } = {},
): { shapes: GtfsShape[]; anomalies: ShapeAnomaly[] } => {
    const grouped = new Map<string, { seq: number; lat: number; lon: number }[]>();
    for (const p of parsed) {
        if (!p.shape_id) continue;
        const lat = parseFloat(p.shape_pt_lat);
        const lon = parseFloat(p.shape_pt_lon);
        if (Number.isNaN(lat) || Number.isNaN(lon)) continue;
        if (!grouped.has(p.shape_id)) grouped.set(p.shape_id, []);
        grouped.get(p.shape_id)!.push({
            seq: parseInt(p.shape_pt_sequence) || 0,
            lat,
            lon,
        });
    }
    const anomalies: ShapeAnomaly[] = [];
    const shapes = Array.from(grouped.entries()).map(([id, pts]) => {
        const { points: deinterleaved, hadDuplicateSequences } = deinterleaveWithDuplicateFlag(pts);
        // CIV-2025: every mode takes the corruption guard; only an agency's keepLongShapeJumps opt-out exempts a shape.
        // One segment-length pass and median serve both guards. A cut keeps the leading steps, so the
        // clustered-jump guard then takes that prefix and a median over the prefix alone, as it did when
        // it recomputed both from the truncated points.
        const segLens = deinterleaved.length < 4 ? [] : segmentLengths(deinterleaved);
        const segMedian = medianSegmentLength(segLens);
        const truncated = exemptShapeIds.has(id)
            ? deinterleaved
            : truncateWithSegmentLengths(deinterleaved, segLens, segMedian);
        const wasTruncated = truncated.length < deinterleaved.length;
        const clusteredSegLens = wasTruncated ? segLens.slice(0, truncated.length - 1) : segLens;
        const clusteredMedian = wasTruncated ? (medianSegmentLength(clusteredSegLens) || 1) : (segMedian || 1);
        const hasClusteredJumps = findClusteredJumpRangesWith(truncated, clusteredSegLens, clusteredMedian).length > 0;
        let finalPoints = truncated;
        let repairedClusteredJumps = false;
        // Agency opt-in: the repair reads a real out-and-back on long grid segments as an
        // interleaved detour. Streamline Goldline (#433) runs out and back on Durston, Hunters
        // Way and Babcock with 300-611 m segments; the repair cut points 80-103 and left six
        // stops 95-512 m off the line. Such shapes stay raw and are still flagged.
        if (hasClusteredJumps && !options.skipClusteredJumpRepair) {
            const repair = repairClusteredJumps(truncated);
            if (repair.repaired) {
                finalPoints = repair.points;
                repairedClusteredJumps = true;
            }
        }
        if (hadDuplicateSequences || wasTruncated || hasClusteredJumps) {
            anomalies.push({
                shapeId: id,
                truncated: wasTruncated,
                deinterleaved: hadDuplicateSequences,
                clusteredJumps: hasClusteredJumps,
                repairedClusteredJumps,
            });
        }
        return { id, points: finalPoints };
    });
    return { shapes, anomalies };
};

/**
 * GTFS file manifest — maps internal keys to filenames inside the ZIP.
 */
const GTFS_FILES = {
    agencies: 'agency.txt',
    routes: 'routes.txt',
    trips: 'trips.txt',
    stops: 'stops.txt',
    stopTimes: 'stop_times.txt',
    calendar: 'calendar.txt',
    calendarDates: 'calendar_dates.txt',
    shapes: 'shapes.txt',
    feedInfo: 'feed_info.txt',
    frequencies: 'frequencies.txt',
    fareAttributes: 'fare_attributes.txt',
    fareRules: 'fare_rules.txt',
    // Fares V2
    fareProducts: 'fare_products.txt',
    riderCategories: 'rider_categories.txt',
    fareLegRules: 'fare_leg_rules.txt'
} as const;

/**
 * Files that won't throw if missing.
 * calendar.txt is now optional — many agencies (including MTA) use only
 * calendar_dates.txt for exception-based scheduling.
 * agency.txt is technically required by the spec but some feeds omit it.
 */
const OPTIONAL_FILES = new Set(['feedInfo', 'shapes', 'calendar', 'calendarDates', 'agencies', 'frequencies', 'fareAttributes', 'fareRules', 'fareProducts', 'riderCategories', 'fareLegRules']);

/**
 * Synthesize GtfsCalendar entries from calendar_dates.txt when calendar.txt
 * is missing. Groups service dates by service_id and infers which days of
 * the week the service operates on by analysing the dates.
 */
export function synthesizeCalendarFromDates(calendarDates: GtfsCalendarDate[]): GtfsCalendar[] {
    // Only look at "added" entries (exception_type '1')
    const addedByService = new Map<string, string[]>();
    for (const cd of calendarDates) {
        if (cd.exception_type !== '1') continue;
        if (!addedByService.has(cd.service_id)) addedByService.set(cd.service_id, []);
        addedByService.get(cd.service_id)!.push(cd.date);
    }

    const results: GtfsCalendar[] = [];
    for (const [serviceId, dates] of addedByService.entries()) {
        // Count occurrences of each day-of-week across all service dates
        const dayCounts = [0, 0, 0, 0, 0, 0, 0]; // Sun=0 .. Sat=6

        let minDate = dates[0];
        let maxDate = dates[0];

        for (const dateStr of dates) {
            // GTFS dates are YYYYMMDD
            const y = parseInt(dateStr.substring(0, 4));
            const m = parseInt(dateStr.substring(4, 6)) - 1;
            const d = parseInt(dateStr.substring(6, 8));
            const date = new Date(y, m, d);
            const dow = date.getDay(); // 0=Sunday
            dayCounts[dow]++;

            if (dateStr < minDate) minDate = dateStr;
            if (dateStr > maxDate) maxDate = dateStr;
        }

        // A day is "active" if it appears in at least 20% of the weeks covered, or at least 2 times.
        // "Weeks covered" must come from the actual date span (maxDate - minDate), not from
        // dates.length / 7: a service_id with a long real span but only a couple of stray
        // dates on another day-of-week (e.g. a Sunday-schedule service_id whose calendar_dates
        // also list two Monday and two Thursday holiday-observed dates, spanning nearly a full
        // year) previously computed totalWeeks from its total occurrence count, which for a
        // sparse holiday-exception day-of-week stayed low enough to pin the threshold at the
        // floor of 2 -- exactly matching those 2 holiday dates, so Monday/Thursday got flagged
        // as regular weekly service. That promotes it out of calendar_dates.txt into a
        // synthesized calendar.txt entry, which Step 1 of getActiveServiceIds trusts
        // unconditionally with no occurrence-count check -- bypassing Step 2's existing
        // anti-holiday-contamination heuristic (>=4 occurrences, or >=3 with exact 7-day gaps)
        // entirely. Result: every Monday and Thursday pooled that service_id's low-frequency
        // Sunday trips in with the real weekday trips (Suffolk County Transit route 66: real
        // ~30 min weekday headway computed as 16/22 min, #338).
        const spanDays = dayNumber(maxDate) - dayNumber(minDate);
        const totalWeeks = Math.max(1, spanDays / 7);
        const threshold = Math.max(2, totalWeeks * 0.2);

        const entry: GtfsCalendar = {
            service_id: serviceId,
            monday: dayCounts[1] >= threshold ? '1' : '0',
            tuesday: dayCounts[2] >= threshold ? '1' : '0',
            wednesday: dayCounts[3] >= threshold ? '1' : '0',
            thursday: dayCounts[4] >= threshold ? '1' : '0',
            friday: dayCounts[5] >= threshold ? '1' : '0',
            saturday: dayCounts[6] >= threshold ? '1' : '0',
            sunday: dayCounts[0] >= threshold ? '1' : '0',
            start_date: minDate,
            end_date: maxDate,
        };

        // Only add to synthesized calendar if at least one day-of-week flag is active.
        // Must check the 7 DOW fields explicitly — Object.values(entry) would also match
        // service_id='1' or other non-DOW string fields that happen to equal '1'.
        // All-zero entries must be excluded so getActiveServiceIds Step 2 can handle
        // infrequent/one-off services directly via calendar_dates lookup.
        const hasActiveDay = entry.monday === '1' || entry.tuesday === '1' ||
            entry.wednesday === '1' || entry.thursday === '1' || entry.friday === '1' ||
            entry.saturday === '1' || entry.sunday === '1';
        if (hasActiveDay) results.push(entry);
    }

    return results;
}

/**
 * Parse a GTFS ZIP file (File or ArrayBuffer) into structured GtfsData.
 *
 * Accepts an optional `onStatus` callback used by web workers to report
 * parsing progress back to the main thread.
 * 
 * Supports feeds that use `calendar.txt`, `calendar_dates.txt`, or both.
 * When only `calendar_dates.txt` is present, calendar entries are synthesized
 * by analyzing the day-of-week distribution of service dates.
 */
// The first two colon-separated fields of the trimmed time, with ":00" for seconds. Found by colon
// positions instead of splitting, so the common case allocates no array. Fewer than two colons (or no
// time) leaves the value untouched, spaces and all, as the split version did.
const dropSeconds = (t: string | undefined): string | undefined => {
    if (!t) return t;
    const s = t.trim();
    const first = s.indexOf(':');
    if (first < 0) return t;
    const second = s.indexOf(':', first + 1);
    if (second < 0) return t;
    return `${s.slice(0, first)}:${s.slice(first + 1, second)}:00`;
};

/**
 * #1824 (CIV-2959): every feed time is read in whole minutes (its seconds dropped), as Atlas always has, except on the
 * routes the agency config lists in `secondsRoutes` (by short name). There the timetable itself runs to the second and
 * whole minutes read it a minute too often (TTC Line 4 every 5:30 read "every 5"), so its times keep their seconds.
 */
export function dropFeedSeconds(gtfsData: Partial<GtfsData>, secondsRoutes: readonly string[] | undefined): void {
    const kept = new Set((secondsRoutes ?? []).map(s => s.trim()));
    const keepRoute = new Set((gtfsData.routes ?? []).filter(r => kept.has((r.route_short_name ?? '').trim())).map(r => r.route_id));
    const keepTrip = new Set((gtfsData.trips ?? []).filter(t => keepRoute.has(t.route_id)).map(t => t.trip_id));
    for (const st of (gtfsData.stopTimes ?? []) as Array<{ trip_id: string; departure_time?: string; arrival_time?: string }>) {
        if (keepTrip.has(st.trip_id)) continue;
        st.departure_time = dropSeconds(st.departure_time);
        st.arrival_time = dropSeconds(st.arrival_time);
    }
    for (const f of (gtfsData.frequencies ?? []) as Array<{ trip_id: string; start_time?: string; end_time?: string }>) {
        if (keepTrip.has(f.trip_id)) continue;
        f.start_time = dropSeconds(f.start_time);
        f.end_time = dropSeconds(f.end_time);
    }
}

export const parseGtfsZip = async (
    file: File | ArrayBuffer,
    onStatus?: (message: string) => void,
    options: { keepLongShapeJumps?: boolean; skipClusteredJumpRepair?: boolean; agencySlug?: string; secondsRoutes?: readonly string[]; streamMinBytes?: number } = {},
): Promise<GtfsData> => {
    onStatus?.('Loading ZIP archive...');
    const zip = await JSZip.loadAsync(file);

    // Auto-detect subdirectory base path — some feeds wrap GTFS files in a folder
    // (e.g. "google_transit/routes.txt", "GTFS/routes.txt"). Our parser only looks
    // at the root level by default, so we find the folder containing routes.txt first.
    let basePath = '';
    if (!zip.file('routes.txt')) {
        const routesEntry = Object.keys(zip.files).find(f =>
            f.endsWith('/routes.txt') && !zip.files[f].dir
        );
        if (routesEntry) {
            basePath = routesEntry.slice(0, routesEntry.length - 'routes.txt'.length);
            onStatus?.(`Detected subdirectory layout — base: "${basePath}"`);
        }
    }

    const gtfsData: Partial<GtfsData> = {
        agencies: [],     // Default to empty array
        shapes: [],       // Default to empty array
        calendarDates: [], // Default to empty array
        frequencies: [],   // Default to empty array
        fareAttributes: [],
        fareRules: [],
        // V2
        fareProducts: [],
        riderCategories: [],
        fareLegRules: []
    };

    let rawShapes: any[] | null = null;
    for (const [key, filename] of Object.entries(GTFS_FILES)) {
        onStatus?.(`Parsing ${filename}...`);
        const zipFile = zip.file(basePath + filename);

        if (zipFile) {
            // Files too big for one JS string go through the streaming parser; everything else is unchanged.
            const size = (zipFile as any)._data?.uncompressedSize as number | undefined;
            const parsed = size !== undefined && size > (options.streamMinBytes ?? STREAM_PARSE_MIN_BYTES)
                ? await parseCsvStream(zipFile.nodeStream())
                : parseCsv(await zipFile.async('text'));

            if (key === 'shapes') {
                rawShapes = parsed as any[];
            } else {
                (gtfsData as any)[key] = parsed;
            }
        } else if (!OPTIONAL_FILES.has(key)) {
            throw new Error(`Missing required GTFS file: ${filename}`);
        }
    }

    dropFeedSeconds(gtfsData, options.secondsRoutes);
    const reordered = orderTripStops((gtfsData.stopTimes ?? []) as GtfsStopTime[]);
    if (reordered > 0) onStatus?.(`Put the stops of ${reordered} trip(s) in stop_sequence order; stop_times.txt lists them out of order (CIV-7670).`);

    if (rawShapes) {
        // Agency opt-in: rural highway shapes can have several multi-kilometre steps between
        // town sections, which the jump guard reads as corruption. Redwood Coast Transit 20
        // (Eureka-Crescent City, median step ~40 m, steps up to 2.7-3 km on US 101) was cut
        // to its first 2-3 km, so the trunk had no route line (#776). Such agencies exempt
        // every shape (CIV-2025: no mode is exempt by itself).
        const exemptShapeIds = new Set(
            (gtfsData.trips ?? [])
                .filter(trip => options.keepLongShapeJumps && trip.shape_id)
                .map(trip => trip.shape_id as string),
        );
        const { shapes, anomalies } = groupShapes(rawShapes, exemptShapeIds, { skipClusteredJumpRepair: options.skipClusteredJumpRepair });
        gtfsData.shapes = shapes;
        if (anomalies.length > 0) gtfsData.shapeAnomalies = anomalies;
    }

    // If calendar.txt is missing but calendar_dates.txt exists, synthesize calendar entries
    if ((!gtfsData.calendar || gtfsData.calendar.length === 0) && gtfsData.calendarDates && gtfsData.calendarDates.length > 0) {
        onStatus?.('Synthesizing calendar from calendar_dates.txt...');
        gtfsData.calendar = synthesizeCalendarFromDates(gtfsData.calendarDates);
        gtfsData.calendarSynthesized = true;
    }

    // If both are missing (or empty after synthesis), that's a problem.
    // If calendarDates has entries even with no synthesized calendar, let it
    // through — getActiveServiceIds Step 2 handles exception-only feeds directly.
    if ((!gtfsData.calendar || gtfsData.calendar.length === 0) &&
        (!gtfsData.calendarDates || gtfsData.calendarDates.length === 0)) {
        throw new Error('GTFS feed must contain either calendar.txt or calendar_dates.txt');
    }

    // If agency.txt is missing, synthesize from feed_info or use a default
    if (!gtfsData.agencies || gtfsData.agencies.length === 0) {
        const feedInfo = gtfsData.feedInfo;
        const name = (feedInfo && Array.isArray(feedInfo) && feedInfo.length > 0 && feedInfo[0].feed_publisher_name)
            ? feedInfo[0].feed_publisher_name
            : 'Unknown Agency';
        gtfsData.agencies = [{ agency_name: name }];
    }

    // For single-agency feeds where routes don't have agency_id,
    // assign the sole agency's ID to all routes
    if (gtfsData.agencies.length === 1 && gtfsData.routes) {
        const soleAgencyId = gtfsData.agencies[0].agency_id;
        if (soleAgencyId) {
            for (const route of gtfsData.routes) {
                if (!route.agency_id) route.agency_id = soleAgencyId;
            }
        }
    }

    return gtfsData as GtfsData;
};
