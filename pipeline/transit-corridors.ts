import { GtfsData, CorridorResult, DayName } from '../types/gtfs';
import { t2m } from './transit-utils';
import { stopTimesOf, TripStopTimes } from './stopTimesView.js';
import { getActiveServiceIds } from './activeServiceIds';
import { readWeekOf } from './readWeek';

import { WEEKDAYS } from '../shared/rules/days';
import { OUTLIER_GAP_RATIO } from './headwayStats';

/**
 * Identifies shared road segments (links) between consecutive stops and
 * calculates aggregate frequency for corridors served by 2+ routes.
 */
export const calculateCorridors = (
    gtfs: GtfsData,
    day: string,
    startTimeMins: number,
    endTimeMins: number,
    referenceDate?: string
): CorridorResult[] => {
    const { trips } = gtfs;
    // CIV-1101: with no date passed in, read the one service-day model's week (readWeekOf).
    const { calendar, calendarDates, referenceDate: refDate } = referenceDate
        ? { calendar: gtfs.calendar, calendarDates: gtfs.calendarDates, referenceDate }
        : readWeekOf(gtfs);

    const dayNames: DayName[] = day === 'Weekday'
        ? WEEKDAYS
        : day === 'Saturday' ? ['Saturday'] : ['Sunday'];

    const activeServiceIds = new Set<string>();
    for (const d of dayNames) {
        for (const id of getActiveServiceIds(calendar, calendarDates, d, refDate)) {
            activeServiceIds.add(id);
        }
    }

    const activeTrips = new Set<string>();
    const tripToRoute = new Map<string, string>();
    for (const trip of trips) {
        if (!activeServiceIds.has(trip.service_id)) continue;
        activeTrips.add(trip.trip_id);
        tripToRoute.set(trip.trip_id, trip.route_id);
    }

    const linkMap = new Map<string, { times: number[]; routes: Set<string>; stopA: string; stopB: string }>();
    // CIV-6515: each active trip's rows from the stop_times view (stopTimesView.ts), in the order trips first appear.
    for (const [tripId, sequence] of new TripStopTimes(stopTimesOf(gtfs))) {
        if (!activeTrips.has(tripId)) continue;
        const sortedSeq = sequence.sort((a, b) => parseInt(a.stop_sequence) - parseInt(b.stop_sequence));
        const routeId = tripToRoute.get(tripId)!;

        for (let i = 0; i < sortedSeq.length - 1; i++) {
            const stA = sortedSeq[i];
            const stB = sortedSeq[i + 1];
            const depTime = t2m(stA.departure_time);
            if (depTime === null || depTime < startTimeMins || depTime > endTimeMins) continue;

            const linkId = `${stA.stop_id}->${stB.stop_id}`;
            if (!linkMap.has(linkId)) {
                linkMap.set(linkId, { times: [], routes: new Set(), stopA: stA.stop_id, stopB: stB.stop_id });
            }
            const linkData = linkMap.get(linkId)!;
            linkData.times.push(depTime);
            linkData.routes.add(routeId);
        }
    }

    const corridorResults: CorridorResult[] = [];

    for (const [linkId, data] of linkMap.entries()) {
        if (data.routes.size < 2) continue;

        const sortedTimes = Array.from(new Set(data.times)).sort((a, b) => a - b);
        if (sortedTimes.length < 2) continue;

        const gaps: number[] = [];
        for (let i = 1; i < sortedTimes.length; i++) gaps.push(sortedTimes[i] - sortedTimes[i - 1]);

        const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;

        // O(n) two-pointer peak detection
        let maxTripsInWindow = 0;
        let peakAvg = avg;
        let rPtr = 0;
        for (let lPtr = 0; lPtr < sortedTimes.length; lPtr++) {
            const end = sortedTimes[lPtr] + 120;
            while (rPtr < sortedTimes.length && sortedTimes[rPtr] <= end) rPtr++;
            const count = rPtr - lPtr;
            if (count > maxTripsInWindow) {
                maxTripsInWindow = count;
                const pGaps = [];
                for (let j = lPtr + 1; j < rPtr; j++) pGaps.push(sortedTimes[j] - sortedTimes[j - 1]);
                peakAvg = pGaps.length ? pGaps.reduce((a, b) => a + b, 0) / pGaps.length : avg;
            }
        }

        const corrVariance = gaps.length > 1
            ? gaps.reduce((acc, h) => acc + Math.pow(h - avg, 2), 0) / (gaps.length - 1)
            : 0;
        const corrStdDev = Math.sqrt(corrVariance);
        const corrConsistency = avg > 0 ? Math.max(0, 100 - (corrStdDev / avg) * 50) : 0;
        const corrOutlierPenalty = (gaps.filter(g => g > avg * OUTLIER_GAP_RATIO).length / gaps.length) * 40;
        const corrBunchingFactor = gaps.filter(g => g < avg * 0.25).length / (gaps.length || 1);
        const corrBunchingPenalty = corrBunchingFactor * 60;
        const corrReliability = Math.max(0, corrConsistency - corrOutlierPenalty - corrBunchingPenalty);

        corridorResults.push({
            linkId,
            stopA: data.stopA,
            stopB: data.stopB,
            routeIds: Array.from(data.routes),
            tripCount: sortedTimes.length,
            avgHeadway: Math.round(avg * 10) / 10,
            peakHeadway: Math.round(peakAvg * 10) / 10,
            reliabilityScore: Math.round(corrReliability),
        });
    }

    return corridorResults.sort((a, b) => a.avgHeadway - b.avgHeadway);
};
