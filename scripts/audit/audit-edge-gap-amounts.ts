import { basename } from 'path';
import { GTFS_FILES_DIR } from '../../pipeline/gtfsArchivePath';
import { EDGE_GAP_AMOUNT_RULES, edgeGapPeriods, gtfsZips, type EdgeGapCounts } from './auditFeeds';
import { TIER_MAXES, nearMissGrace } from '../../shared/rules/frequency';
import { median } from '../../shared/segmentStats';

const archives = gtfsZips(GTFS_FILES_DIR);

const amountRules = EDGE_GAP_AMOUNT_RULES;

type EdgeStats = {
  periods: number;
  opening: number;
  closing: number;
  both: number;
  actualOpening: number;
  actualClosing: number;
  windowOpening: number;
  windowClosing: number;
  amountCapture: Record<string, number>;
  actualAmountCapture: Record<string, number>;
  windowAmountCapture: Record<string, number>;
  excessBuckets: Record<string, number>;
  actualEdgeRatios: number[];
  actualEdgeToMedianInternalRatios: number[];
  examples: Array<Record<string, unknown>>;
};

const stats = new Map<number, EdgeStats>();
for (const tier of TIER_MAXES) {
  stats.set(tier, {
    periods: 0,
    opening: 0,
    closing: 0,
    both: 0,
    actualOpening: 0,
    actualClosing: 0,
    windowOpening: 0,
    windowClosing: 0,
    amountCapture: Object.fromEntries(Object.keys(amountRules).map(name => [name, 0])),
    actualAmountCapture: Object.fromEntries(Object.keys(amountRules).map(name => [name, 0])),
    windowAmountCapture: Object.fromEntries(Object.keys(amountRules).map(name => [name, 0])),
    excessBuckets: {},
    actualEdgeRatios: [],
    actualEdgeToMedianInternalRatios: [],
    examples: [],
  });
}

const increment = (record: Record<string, number>, key: string) => { record[key] = (record[key] ?? 0) + 1; };

const quantiles = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
  return {
    n: sorted.length,
    p25: at(0.25),
    p50: at(0.50),
    p75: at(0.75),
    p90: at(0.90),
    p95: at(0.95),
    p99: at(0.99),
    max: sorted[sorted.length - 1],
  };
};



const counts: EdgeGapCounts = { feedsWithRows: 0, skipped: 0, rawRows: 0, periods: 0 };
for await (const { index, routeNames, raw, window, dayConfig } of edgeGapPeriods(archives, counts)) {
  const tiers = dayConfig.tiers;
  const gaps = window.times.slice(1).map((time, gapIndex) => time - window.times[gapIndex]);
  for (const tier of tiers) {
    const summary = stats.get(tier)!;
    summary.periods++;
    const grace = nearMissGrace(tier);
    const openingGap = gaps[0];
    const closingGap = gaps[gaps.length - 1];
    const internalPasses = gaps.slice(1, -1).every(gap => gap <= tier);
    const bothEligible = openingGap > tier && closingGap > tier && internalPasses && window.times.length - 2 >= 3;
    const openingEligible = openingGap > tier && internalPasses && (closingGap <= tier || bothEligible) && window.times.length - 1 >= 3;
    const closingEligible = closingGap > tier && internalPasses && (openingGap <= tier || bothEligible) && window.times.length - 1 >= 3;
    const internalMedian = median(gaps.slice(1, -1));
    if (openingEligible) {
      summary.opening++;
      if (window.actualOpening) summary.actualOpening++;
      else summary.windowOpening++;
      if (window.actualOpening) {
        summary.actualEdgeRatios.push(openingGap / tier);
        if (internalMedian != null && internalMedian > 0) summary.actualEdgeToMedianInternalRatios.push(openingGap / internalMedian);
      }
      const excess = openingGap - tier;
      const bucket = excess <= 5 ? '1–5 minutes over' : excess <= 10 ? '6–10 minutes over' : excess <= 15 ? '11–15 minutes over' : excess <= 20 ? '16–20 minutes over' : 'more than 20 minutes over';
      increment(summary.excessBuckets, bucket);
      for (const [name, limit] of Object.entries(amountRules)) {
        if (openingGap <= limit(tier)) {
          summary.amountCapture[name]++;
          if (window.actualOpening) summary.actualAmountCapture[name]++;
          else summary.windowAmountCapture[name]++;
        }
      }
      if (summary.examples.length < 30) summary.examples.push({ feed: basename(archives[index], '.zip'), route: routeNames.get(raw.route) ?? raw.route, day: raw.day, tier, side: 'opening', gap: openingGap, actualServiceEdge: window.actualOpening, mode: raw.railLike ? 'rail' : 'surface' });
    }
    if (closingEligible) {
      summary.closing++;
      if (window.actualClosing) summary.actualClosing++;
      else summary.windowClosing++;
      if (window.actualClosing) {
        summary.actualEdgeRatios.push(closingGap / tier);
        if (internalMedian != null && internalMedian > 0) summary.actualEdgeToMedianInternalRatios.push(closingGap / internalMedian);
      }
      const excess = closingGap - tier;
      const bucket = excess <= 5 ? '1–5 minutes over' : excess <= 10 ? '6–10 minutes over' : excess <= 15 ? '11–15 minutes over' : excess <= 20 ? '16–20 minutes over' : 'more than 20 minutes over';
      increment(summary.excessBuckets, bucket);
      for (const [name, limit] of Object.entries(amountRules)) {
        if (closingGap <= limit(tier)) {
          summary.amountCapture[name]++;
          if (window.actualClosing) summary.actualAmountCapture[name]++;
          else summary.windowAmountCapture[name]++;
        }
      }
      if (summary.examples.length < 30) summary.examples.push({ feed: basename(archives[index], '.zip'), route: routeNames.get(raw.route) ?? raw.route, day: raw.day, tier, side: 'closing', gap: closingGap, actualServiceEdge: window.actualClosing, mode: raw.railLike ? 'rail' : 'surface' });
    }
    if (bothEligible) summary.both++;
  }
}

const outputTiers = Object.fromEntries([...stats.entries()].map(([tier, summary]) => [tier, {
  ...summary,
  actualEdgeRatios: quantiles(summary.actualEdgeRatios),
  actualEdgeToMedianInternalRatios: quantiles(summary.actualEdgeToMedianInternalRatios),
}]));

console.log(JSON.stringify({ archiveCount: archives.length, feedsWithRows: counts.feedsWithRows, skipped: counts.skipped, rawRows: counts.rawRows, periods: counts.periods, tiers: outputTiers }, null, 2));
