import { DayName } from './dayTypes.js';
import { TIER_MAXES } from './rules/frequency.js';
import { EDGE_GAP_ALLOWANCE_MINUTES, GRACE_FLOOR_MIN_GAPS, GRACE_MINUTES, GRACE_PERCENT, MAX_NEAR_MISSES, VIOLATION_PERCENT } from './rules/frequency.js';

export type TierDeterminerContext = {
    rawDepartureTimes: readonly number[];
    analysisTimes: readonly number[];
    day: DayName;
    routeType: string;
};

export type TierDeterminer = (
    headways: number[],
    tripCount: number,
    spanMinutes: number,
    tiers: number[],
    graceMinutes: number,
    maxGraceViolations: number,
    gracePercent: number,
    violationPercent: number,
    context: TierDeterminerContext,
    violationPercentByTier?: Record<number, number>,
    preCountedGraceViolations?: number,
) => string;

// The near-miss settings live in shared/rules/frequency.ts (CIV-1612), so the Docs page states the same numbers.
export { EDGE_GAP_ALLOWANCE_MINUTES, GRACE_FLOOR_MIN_GAPS };

export type EdgeGapAllowanceSide = 'opening' | 'closing' | 'both';

type EdgeGapAllowanceResult = {
    tier: string;
    edgeGapAllowance?: EdgeGapAllowanceSide;
};

/**
 * Determines the frequency tier for a route based on headway analysis.
 * Returns the tightest tier the route sustains across the full span.
 */
export const determineTier = (
    headways: number[],
    tripCount: number,
    spanMinutes: number,
    tiers: number[] = TIER_MAXES,
    graceMinutes: number = GRACE_MINUTES,
    maxGraceViolations: number = 0,
    gracePercent: number = GRACE_PERCENT,
    violationPercent: number = VIOLATION_PERCENT,
    violationPercentByTier?: Record<number, number>,
    preCountedGraceViolations: number = 0,
): string => {
    for (const T of tiers) {
        const grace = Math.max(graceMinutes, Math.round(T * gracePercent));
        const tierViolationPercent = violationPercentByTier?.[T] ?? violationPercent;
        const gapCount = headways.length + preCountedGraceViolations;
        const percentageAllowance = Math.floor(gapCount * tierViolationPercent);
        const floorAllowance = gapCount >= GRACE_FLOOR_MIN_GAPS ? 1 : 0;
        const allowedViolations = Math.min(MAX_NEAR_MISSES, Math.max(maxGraceViolations, percentageAllowance, floorAllowance));
        const minTrips = Math.ceil(spanMinutes / T);
        if (tripCount < minTrips) continue;

        let graceCount = preCountedGraceViolations;
        let fail = false;
        for (const h of headways) {
            if (h <= T) continue;
            if (h <= T + grace) {
                graceCount++;
                if (graceCount > allowedViolations) { fail = true; break; }
            } else {
                fail = true; break;
            }
        }
        if (!fail) return String(T);
    }
    return 'span';
};

/**
 * Determine a tier while allowing each true opening or closing gap to exceed
 * the target tier by up to ten minutes total. This is an absolute ceiling,
 * not ten minutes added to the ordinary grace allowance.
 *
 * The existing grace rules remain unchanged for every other gap. Each
 * qualifying edge also consumes one slot in the same bounded near-miss
 * allowance, so the edge booster cannot silently stack on top of the internal
 * exception budget. When both edges qualify, they are removed independently
 * from the tested sequence and consume two slots.
 * Removing edge departures keeps the normal trip-count and sustained-cadence
 * checks honest: at least four departures must remain when an edge exception
 * is used. Ordinary classifications retain the separate three-departure
 * minimum below.
 */
// Typed as a TierDeterminer's arguments; the 11th (preCountedGraceViolations) is not used here, as before (CIV-1004).
export const determineTierWithEdgeGapAllowanceDetail = (
    ...[
        headways,
        tripCount,
        spanMinutes,
        tiers,
        graceMinutes,
        maxGraceViolations,
        gracePercent,
        violationPercent,
        context,
        violationPercentByTier,
    ]: Parameters<TierDeterminer>
): EdgeGapAllowanceResult => {
    const analysisTimes = [...context.analysisTimes];
    const rawTimes = context.rawDepartureTimes;
    const actualOpening = !rawTimes.some(time => time < analysisTimes[0]);
    const actualClosing = !rawTimes.some(time => time > analysisTimes[analysisTimes.length - 1]);

    for (const tier of tiers) {
        const gaps = analysisTimes.slice(1).map((time, index) => time - analysisTimes[index]);
        const existingGrace = Math.max(graceMinutes, Math.round(tier * gracePercent));
        const openingEligible = actualOpening
            && gaps[0] > tier + existingGrace
            && gaps[0] <= tier + EDGE_GAP_ALLOWANCE_MINUTES;
        const closingEligible = actualClosing
            && gaps[gaps.length - 1] > tier + existingGrace
            && gaps[gaps.length - 1] <= tier + EDGE_GAP_ALLOWANCE_MINUTES;

        const variants: Array<{ opening: boolean; closing: boolean }> = [];
        if (openingEligible && closingEligible) {
            variants.push({ opening: true, closing: true });
        } else {
            if (openingEligible) variants.push({ opening: true, closing: false });
            if (closingEligible) variants.push({ opening: false, closing: true });
        }

        for (const variant of variants) {
            const trimmed = analysisTimes.slice(variant.opening ? 1 : 0, variant.closing ? -1 : undefined);
            if (trimmed.length < 4) continue;
            const trimmedGaps = trimmed.slice(1).map((time, index) => time - trimmed[index]);
            if (determineTier(
                trimmedGaps,
                trimmed.length,
                trimmed[trimmed.length - 1] - trimmed[0],
                [tier],
                graceMinutes,
                maxGraceViolations,
                gracePercent,
                violationPercent,
                violationPercentByTier,
                Number(variant.opening) + Number(variant.closing),
            ) === String(tier)) {
                return {
                    tier: String(tier),
                    edgeGapAllowance: variant.opening && variant.closing
                        ? 'both'
                        : variant.opening ? 'opening' : 'closing',
                };
            }
        }

        // Preserve the baseline calculation exactly when neither edge is
        // eligible for this tier.
        if (!openingEligible && !closingEligible && determineTier(
            gaps,
            analysisTimes.length,
            analysisTimes[analysisTimes.length - 1] - analysisTimes[0],
            [tier],
            graceMinutes,
            maxGraceViolations,
            gracePercent,
            violationPercent,
            violationPercentByTier,
        ) === String(tier)) {
            return { tier: String(tier) };
        }
    }

    // Keep the unused baseline arguments explicit: this determiner has the
    // same signature as production and replaces only tier selection.
    void headways;
    void tripCount;
    void spanMinutes;
    return { tier: 'span' };
};

export const determineTierWithEdgeGapAllowance: TierDeterminer = (...args) =>
    determineTierWithEdgeGapAllowanceDetail(...args).tier;
