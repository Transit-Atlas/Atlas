/**
 * Which test files run first, and which CI part runs them (CIV-6187). Vitest starts the largest files first and deals files
 * out by name, so the slowest one (cardRowSweep-1069, a 16-line file that works for over a minute) started last and ran
 * alone at the end of its part, with the other parts long done. Here the slow files start first and are spread evenly.
 *
 * The seconds only steer the order: a file missing here, renamed or faster than it was still runs, once, in exactly one
 * part. They are one CI run's times (49843904259, files of 3 seconds or more).
 */
import { relative } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

export const SLOW_TEST_SECONDS: Readonly<Record<string, number>> = {
  'pipeline/__tests__/cardRowSweep-1069.test.ts': 141,
  'pipeline/__tests__/tripSets.test.ts': 58,
  'scripts/__tests__/mergeReady.test.ts': 12,
  'src/hooks/__tests__/routeFilterParity.test.ts': 11,
  'pipeline/__tests__/stop-departures-toward.test.ts': 9,
  'pipeline/__tests__/pooled-headline-real-feeds.test.ts': 9,
  'pipeline/__tests__/overnight-night-routes.test.ts': 7,
  'pipeline/__tests__/rush-sibling-stops-1389.test.ts': 7,
  'pipeline/__tests__/rush-pool-read.test.ts': 7,
  'pipeline/__tests__/weekday-shape-map-day.test.ts': 7,
  'pipeline/__tests__/rush-hour-dedupe.test.ts': 7,
  'mcp/routeStandardsSize-1511.test.ts': 6,
  'pipeline/__tests__/absorbed-stops.test.ts': 6,
  'scripts/__tests__/mergeReadyCloud.test.ts': 6,
  'pipeline/__tests__/noOwnService-1069.test.ts': 6,
  'pipeline/__tests__/rowOwnArrivals-2103.test.ts': 6,
  'pipeline/__tests__/next-service-dates-main-feed.test.ts': 6,
  'pipeline/__tests__/next-service-dates.test.ts': 6,
  'shared/seoCopyLimits.test.ts': 6,
  'src/__tests__/AgencyAreaPages.test.tsx': 5,
  'scripts/__tests__/scriptsBundle.test.ts': 5,
  'pipeline/__tests__/pooled-worst-wait-1072.test.ts': 5,
  'pipeline/__tests__/historyBackfillFeedSha-2356.test.ts': 5,
  'shared/agencyPlaces.test.ts': 4,
  'pipeline/__tests__/historyBackfillWeekendParity-5110.test.ts': 4,
  'pipeline/__tests__/alternating-gaps.test.ts': 4,
  'pipeline/__tests__/restoreFeedInfo-parity-4870.test.ts': 4,
  'pipeline/__tests__/hourly-floor.test.ts': 4,
  'pipeline/__tests__/shared-stretch-overlay.test.ts': 4,
  'pipeline/__tests__/pooled-headline-guard-1534.test.ts': 4,
  'pipeline/__tests__/night-only-dedupe.test.ts': 4,
  'pipeline/__tests__/stop-tiers.test.ts': 4,
  'pipeline/__tests__/thin-pool-floor.test.ts': 4,
  'pipeline/__tests__/historyRefreshSidecar.test.ts': 4,
  'pipeline/__tests__/one-tier-scale.test.ts': 3,
  'pipeline/__tests__/split-shape-terminal.test.ts': 3,
};
/** What every other file is taken to need, with its loading. */
const USUAL_SECONDS = 0.4;

const secondsOf = (path: string): number => SLOW_TEST_SECONDS[path] ?? USUAL_SECONDS;

/** The paths with the slow ones first, slowest first; the rest keep the order they came in. */
export const slowFirst = <T>(files: readonly T[], pathOf: (file: T) => string): T[] =>
  [...files].sort((a, b) => (SLOW_TEST_SECONDS[pathOf(b)] ?? 0) - (SLOW_TEST_SECONDS[pathOf(a)] ?? 0));

/** One part of `count`: each file, slowest first, goes to the part with the least work so far. The same files always split the same way. */
export function evenPart<T>(files: readonly T[], pathOf: (file: T) => string, index: number, count: number): T[] {
  const work = Array.from({ length: count }, () => 0);
  const inOrder = [...files].sort((a, b) => secondsOf(pathOf(b)) - secondsOf(pathOf(a)) || (pathOf(a) < pathOf(b) ? -1 : pathOf(a) > pathOf(b) ? 1 : 0));
  return inOrder.filter(file => {
    const part = work.indexOf(Math.min(...work));
    work[part] += secondsOf(pathOf(file));
    return part === index - 1;
  });
}

export default class SlowFirstSequencer extends BaseSequencer {
  private pathOf = (file: TestSpecification): string => relative(this.ctx.config.root, file.moduleId).replaceAll('\\', '/');

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    return evenPart(files, this.pathOf, index, count);
  }

  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    return slowFirst(await super.sort(files), this.pathOf);
  }
}
