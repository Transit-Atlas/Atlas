import { basename } from 'path';
import { GTFS_FILES_DIR } from '../../pipeline/gtfsArchivePath';
import { DEFAULT_CRITERIA } from '../../pipeline/defaults';
import { defaultCriteriaTier, EDGE_GAP_AMOUNT_RULES, edgeGapPeriods, gtfsZips, type EdgeGapCounts } from './auditFeeds';
import { increment, tierRank as rank } from './auditShared';

const archives = gtfsZips(GTFS_FILES_DIR);

const amountRules: Record<string, (tier: number) => number> = {
  ...EDGE_GAP_AMOUNT_RULES,
  '+5% beyond normal grace': tier => tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.05,
  '+10% beyond normal grace': tier => tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.10,
  '+15% beyond normal grace': tier => tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.15,
  '+20% beyond normal grace': tier => tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.20,
  '+25% beyond normal grace': tier => tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.25,
  'dynamic floor-5% booster, max tier+10': tier => Math.min(
    tier + 10,
    tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + Math.max(5, Math.round(tier * 0.10)),
  ),
  'dynamic 10% booster, max tier+10': tier => Math.min(
    tier + 10,
    tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + Math.round(tier * 0.10),
  ),
  'dynamic 15% booster, max tier+10': tier => Math.min(
    tier + 10,
    tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + Math.round(tier * 0.15),
  ),
  'dynamic 20% booster, max tier+10': tier => Math.min(
    tier + 10,
    tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + Math.round(tier * 0.20),
  ),
  '+10% beyond normal grace, max tier+10': tier => Math.min(tier + 10, tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.10),
  '+15% beyond normal grace, max tier+10': tier => Math.min(tier + 10, tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.15),
  '+20% beyond normal grace, max tier+10': tier => Math.min(tier + 10, tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.20),
  '+25% beyond normal grace, max tier+10': tier => Math.min(tier + 10, tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.25),
  '+20% beyond normal grace, max tier+15': tier => Math.min(tier + 15, tier + Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent)) + tier * 0.20),
};
const impactAmounts = [
  '+10 minutes', '+15 minutes', '+20 minutes', '+10%', '+15%', 'current max(5, 15%)',
  '+5% beyond normal grace', '+10% beyond normal grace', '+15% beyond normal grace',
  '+20% beyond normal grace', '+25% beyond normal grace',
  'dynamic floor-5% booster, max tier+10', 'dynamic 10% booster, max tier+10',
  'dynamic 15% booster, max tier+10', 'dynamic 20% booster, max tier+10',
  '+10% beyond normal grace, max tier+10', '+15% beyond normal grace, max tier+10',
  '+20% beyond normal grace, max tier+10', '+25% beyond normal grace, max tier+10',
  '+20% beyond normal grace, max tier+15',
];
const proposalOnly = process.argv.includes('--proposal-only');
const dynamicOnly = process.argv.includes('--dynamic-only');
const sampleOnly = process.argv.includes('--sample-only');
const edgeCountOnly = process.argv.includes('--edge-count-only');
const impactTreatments: EdgeTreatment[] = edgeCountOnly
  ? ['trim-both', 'trim-both-count-edge']
  : sampleOnly ? ['trim-both', 'one-total']
  : proposalOnly ? ['one-total'] : ['trim-both', 'one-total', 'preserve-frame'];
const amountsToRun = sampleOnly
  ? edgeCountOnly ? ['+10 minutes'] : ['+10 minutes', 'dynamic 10% booster, max tier+10']
  : edgeCountOnly ? ['+10 minutes']
  : dynamicOnly
  ? ['dynamic floor-5% booster, max tier+10']
  : proposalOnly ? ['+10 minutes'] : impactAmounts;

type EdgeMode = 'opening' | 'closing' | 'both';
type EdgeTreatment = 'trim-both' | 'trim-both-count-edge' | 'one-total' | 'preserve-frame';
type EdgeResult = {
  changes: number;
  upgrades: number;
  downgrades: number;
  candidates: number;
  tierChanges: Record<string, number>;
  examples: Array<Record<string, unknown>>;
};

const makeResult = (): EdgeResult => ({ changes: 0, upgrades: 0, downgrades: 0, candidates: 0, tierChanges: {}, examples: [] });

const qualifiesAtTier = (times: number[], tier: number, frame = times, extraExceptionCount = 0): boolean => {
  if (times.length < 2) return false;
  const gaps = times.slice(1).map((time, index) => time - times[index]);
  if (frame.length < Math.ceil((frame[frame.length - 1] - frame[0]) / tier)) return false;
  const grace = Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent));
  // The count-included variant treats each qualifying edge booster as one
  // exception in the same allowance, while retaining the same percentage and
  // cap logic used for the interior gaps.
  const allowanceGapCount = gaps.length + extraExceptionCount;
  const allowedViolations = Math.max(DEFAULT_CRITERIA.maxGraceViolations, Math.floor(allowanceGapCount * DEFAULT_CRITERIA.violationPercent));
  let violations = extraExceptionCount;
  for (const gap of gaps) {
    if (gap <= tier) continue;
    if (gap > tier + grace || ++violations > allowedViolations) return false;
  }
  return true;
};

const candidateTierFor = (
  times: number[],
  tiers: number[],
  actualOpening: boolean,
  actualClosing: boolean,
  mode: EdgeMode,
  limitFor: (tier: number) => number,
  treatment: EdgeTreatment,
): { tier: string; edgeUsed: boolean } => {
  for (const tier of tiers) {
    const gaps = times.slice(1).map((time, index) => time - times[index]);
    const existingGrace = Math.max(DEFAULT_CRITERIA.graceMinutes, Math.round(tier * DEFAULT_CRITERIA.gracePercent));
    const opening = (mode === 'opening' || mode === 'both') && actualOpening && gaps[0] > tier + existingGrace && gaps[0] <= limitFor(tier);
    const closing = (mode === 'closing' || mode === 'both') && actualClosing && gaps[gaps.length - 1] > tier + existingGrace && gaps[gaps.length - 1] <= limitFor(tier);
    const variants = treatment === 'one-total' && mode === 'both' && opening && closing
      ? [{ opening: true, closing: false }, { opening: false, closing: true }]
      : [{ opening, closing }];
    for (const variant of variants) {
      const trims = Number(variant.opening) + Number(variant.closing);
      if (trims && times.length - trims < 4) continue;
      const trimmed = times.slice(variant.opening ? 1 : 0, variant.closing ? -1 : undefined);
      const frame = treatment === 'preserve-frame' ? times : trimmed;
      const edgeExceptionCount = treatment === 'trim-both-count-edge' ? trims : 0;
      if (qualifiesAtTier(trimmed, tier, frame, edgeExceptionCount)) {
        return { tier: String(tier), edgeUsed: Boolean(trims) };
      }
    }
  }
  return { tier: 'span', edgeUsed: false };
};



/** CIV-5218: this audit's tier for a window with no edge allowance (candidateTierFor, neither end trimmed), for the baseline check. */
const baselineTierOf = (times: number[], tiers: readonly number[]): string =>
  candidateTierFor(times, tiers as number[], false, false, 'both', tier => tier, 'trim-both').tier;

const results = new Map<string, EdgeResult>();
for (const treatment of impactTreatments) {
  for (const amount of amountsToRun) {
    for (const mode of ['opening', 'closing', 'both'] as EdgeMode[]) {
      results.set(`${treatment}: ${mode}: ${amount}`, makeResult());
    }
  }
}

const counts: EdgeGapCounts = { feedsWithRows: 0, skipped: 0, rawRows: 0, periods: 0 };
let baselineMismatches = 0;
const proposalAffectedArchives = new Set<string>();

for await (const { index, routeNames, raw, window, dayConfig } of edgeGapPeriods(archives, counts)) {
  const tiers = dayConfig.tiers;
  const gaps = window.times.slice(1).map((time, gapIndex) => time - window.times[gapIndex]);
  const currentTier = defaultCriteriaTier(window.times, tiers);
  // CIV-5218: the check is this audit's own tier reader with no edge allowance (no opening or closing trimmed) against the
  // pipeline's (defaultCriteriaTier); it compared defaultCriteriaTier with itself, so it always read 0.
  if (baselineTierOf(window.times, tiers) !== currentTier) baselineMismatches++;

  for (const treatment of impactTreatments) {
    for (const amount of amountsToRun) {
      const limitFor = amountRules[amount];
      for (const mode of ['opening', 'closing', 'both'] as EdgeMode[]) {
        const result = results.get(`${treatment}: ${mode}: ${amount}`)!;
        const candidate = candidateTierFor(window.times, tiers, window.actualOpening, window.actualClosing, mode, limitFor, treatment);
        if (treatment === 'one-total' && mode === 'both' && amount === '+10 minutes' && candidate.tier !== currentTier) {
          proposalAffectedArchives.add(archives[index]);
        }
        if (candidate.edgeUsed) result.candidates++;
        if (candidate.tier === currentTier) continue;
        result.changes++;
        if (rank(candidate.tier) < rank(currentTier)) result.upgrades++;
        else result.downgrades++;
        increment(result.tierChanges, `${currentTier}->${candidate.tier}`);
        if (sampleOnly && candidate.edgeUsed && result.examples.length < 40) {
          const internalGaps = gaps.slice(1, -1).sort((a, b) => a - b);
          const tripBucket = window.times.length <= 4 ? '3-4' : window.times.length <= 6 ? '5-6' : window.times.length <= 10 ? '7-10' : '11+';
          const sampleKey = `${candidate.tier}|${raw.railLike ? 'rail' : 'surface'}|${tripBucket}|${mode}`;
          if (result.examples.filter(example => example.sampleKey === sampleKey).length >= 2) continue;
          result.examples.push({
            sampleKey,
            feed: basename(archives[index], '.zip'),
            route: routeNames.get(raw.route) ?? raw.route,
            day: raw.day,
            direction: raw.dir,
            mode: raw.railLike ? 'rail' : 'surface',
            tripCount: window.times.length,
            currentTier,
            candidateTier: candidate.tier,
            edgeMode: mode,
            edgeTreatment: treatment,
            openingGap: gaps[0],
            closingGap: gaps[gaps.length - 1],
            internalGapCount: internalGaps.length,
            internalMin: internalGaps[0] ?? null,
            internalMax: internalGaps.at(-1) ?? null,
            internalMedian: internalGaps.length ? internalGaps[Math.floor(internalGaps.length / 2)] : null,
            actualOpening: window.actualOpening,
            actualClosing: window.actualClosing,
          });
        }
      }
    }
  }
}

console.log(JSON.stringify({
  archiveCount: archives.length,
  feedsWithRows: counts.feedsWithRows,
  skipped: counts.skipped,
  rawRows: counts.rawRows,
  periods: counts.periods,
  baselineMismatches,
  proposalAffectedArchives: [...proposalAffectedArchives].sort(),
  results: Object.fromEntries(results),
}, null, 2));
