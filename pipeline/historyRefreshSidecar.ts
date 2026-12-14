/**
 * The weekly refresh's History v2 sidecar (CIV-1101 Part B), split out of refresh.ts so it can be
 * tested: refresh.ts runs its whole pipeline on import.
 *
 * The sidecar reads the week the processor read for each feed (ProcessResult.referenceDate), never
 * a second pick. Sidecars are immutable per period, and the picked week moves with the run date, so
 * a feed reprocessed unchanged reads a later week of the same period. When the kept sidecar's
 * feedSha256 proves it is the same feed, its routes stand (as main did, where the old picker gave
 * the same zip the same date); otherwise this run's routes feed the change check and the conflict
 * is logged.
 */
import { buildSidecar, buildV2RoutesMerged, latestSupersedingKeys, periodFiguresChangedRoutes, sidecarKey, splitFeaturesBySource, SUPERSEDING_PREFIX, supersedingKey, writeSidecar, type HistoryV2Sink, type V2FeedPart } from './historyV2.js';
import { readFeedEvidence } from './historyWeekend.js';
import { readPickedWeekQuality } from './historyRefQuality.js';
import { feedSetSha256, zipSha256 } from './feedPeek.js';
import type { AgencyFeedResult } from './agencyFeeds.js';
import type { HistoryV2Sidecar } from '../shared/historyV2.js';
import { historyWeekendPeriodsFor } from './historyV2Flag.js';

export interface HistoryV2Input {
  buf: Buffer;
  /** The date the processor read for the main feed, and its week's Monday (null on the old picker). */
  referenceDate: string;
  serviceWeekStart: string | null;
  /** The same for each supplemental feed, by url. */
  supplementalReferenceDates?: Record<string, string>;
  /** Supplemental feeds (e.g. rail) and which merged features came from which feed. */
  supplemental?: Array<{ url: string; buf: Buffer }>;
  featureSources?: Array<{ url: string | null; count: number }>;
  /** CIV-1485: the agency's historyNameFromDesc (see BuildV2Options.nameFromDesc). */
  nameFromDesc?: boolean;
}

/** The sidecar input from one processAgencyFeeds result, as refresh passes it. */
export function historyV2InputFor(primary: Pick<AgencyFeedResult, 'referenceDate' | 'serviceWeekStart' | 'supplementalFeatureCounts' | 'featureSources'>, buf: Buffer, supplementalFeeds: ReadonlyArray<{ url: string; buf: Buffer }>, agency: { historyNameFromDesc?: boolean } = {}): HistoryV2Input {
  return {
    ...(agency.historyNameFromDesc ? { nameFromDesc: true } : {}),
    buf,
    referenceDate: primary.referenceDate,
    serviceWeekStart: primary.serviceWeekStart,
    supplementalReferenceDates: Object.fromEntries(primary.supplementalFeatureCounts.map(f => [f.url, f.referenceDate])),
    supplemental: supplementalFeeds.map(f => ({ url: f.url, buf: f.buf })),
    featureSources: primary.featureSources,
  };
}

export interface RefreshSidecarResult {
  sidecar: HistoryV2Sidecar;
  /** The routes the period's change check reads: this run's, or the kept sidecar's. */
  routes: HistoryV2Sidecar['routes'];
  /** Appended to the refresh log line (collisions, a kept sidecar). */
  note: string;
}

/**
 * The routes of one period from the main feed plus its supplemental feeds (refresh, and the two-feed
 * backfill, CIV-1484). The merged features already hold the supplemental feeds' routes; they are split
 * back by feed so each is built with its own calendar evidence, and a clash with the main feed is
 * reported (the main feed's route is kept).
 */
export async function buildMergedV2Routes(
  slug: string,
  features: Array<{ properties: Record<string, unknown> }>,
  v2Input: HistoryV2Input,
): Promise<{ evidence: Awaited<ReturnType<typeof readFeedEvidence>>; built: ReturnType<typeof buildV2RoutesMerged> }> {
  const routeDesc = !!v2Input.nameFromDesc;
  const evidence = await readFeedEvidence(v2Input.buf, { referenceDate: v2Input.referenceDate, routeDesc });
  const supplementalBufs = new Map((v2Input.supplemental ?? []).map(f => [f.url, f.buf]));
  const parts: V2FeedPart[] = [];
  for (const part of splitFeaturesBySource(features, v2Input.featureSources)) {
    if (part.url === null) { parts.push({ url: null, features: part.features, evidence }); continue; }
    const partBuf = supplementalBufs.get(part.url);
    if (!partBuf) { parts.push({ url: part.url, features: part.features, evidence: undefined }); continue; }
    // Never re-pick a week here: a supplemental without the processor's date is a caller bug.
    const referenceDate = v2Input.supplementalReferenceDates?.[part.url];
    if (!referenceDate) throw new Error(`${slug}: no processor reference date for supplemental feed ${part.url}; History sidecar not written`);
    parts.push({ url: part.url, features: part.features, evidence: await readFeedEvidence(partBuf, { referenceDate, routeDesc }) });
  }
  const built = buildV2RoutesMerged(parts, { weekendPeriods: historyWeekendPeriodsFor(slug), ...(routeDesc ? { nameFromDesc: true } : {}) });
  return { evidence, built };
}

/**
 * The feed set hash a History sidecar records: the main zip, then each supplemental zip, in order. The refresh and the
 * backfill both write it (#2356), so a later rebuild can find the rail zip that went with a merged period.
 */
export function historyFeedSha256(input: Pick<HistoryV2Input, 'buf' | 'supplemental'>): string {
  return feedSetSha256([input.buf, ...(input.supplemental ?? []).map(f => f.buf)]);
}

export async function writeRefreshSidecar(
  slug: string,
  periodKey: string,
  features: Array<{ properties: Record<string, unknown> }>,
  v2Input: HistoryV2Input,
  store: {
    sink: HistoryV2Sink;
    peek: (key: string) => Promise<string | null>;
    /** CIV-3209: lists keys under a prefix, to find the period's superseding sidecars. Absent = none are looked for. */
    list?: (prefix: string) => Promise<string[]>;
    /** CIV-3209: write a superseding sidecar when the period's figures changed (ATLAS_HISTORY_SUPERSEDE=1). */
    supersede?: boolean;
  },
): Promise<RefreshSidecarResult> {
  const { evidence, built } = await buildMergedV2Routes(slug, features, v2Input);
  let note = built.collisions.length > 0
    ? `; ${built.collisions.length} route-key collision(s) between feeds, earlier feed's route kept: ${built.collisions.map(c => `${c.key} (${c.droppedFrom} dropped)`).join(', ')}`
    : '';
  const sidecar = buildSidecar(slug, periodKey, evidence.refDate, built.routes, built.supplementalRoutes);
  // The week was picked by vote (a holiday is a day that loses it), so no holiday flag is computed.
  sidecar.refDateQuality = await readPickedWeekQuality(v2Input.buf, evidence.refDate, v2Input.serviceWeekStart);
  sidecar.feedSha256 = historyFeedSha256(v2Input);
  sidecar.mainZipSha256 = zipSha256(v2Input.buf);
  let routes = built.routes;
  if (await writeSidecar(store.sink, sidecar) === 'conflict') {
    const raw = await store.peek(sidecarKey(slug, periodKey));
    const first = raw ? JSON.parse(raw) as HistoryV2Sidecar : null;
    // CIV-3209: the period's current reading is its latest superseding sidecar, else its first one.
    const latestKey = store.list ? latestSupersedingKeys(await store.list(`${SUPERSEDING_PREFIX}${slug}/${periodKey}/`)).get(`${slug}/${periodKey}`) : undefined;
    const latestRaw = latestKey ? await store.peek(latestKey) : null;
    const kept = latestRaw ? JSON.parse(latestRaw) as HistoryV2Sidecar : first;
    const changed = kept?.routes ? periodFiguresChangedRoutes(kept.routes, built.routes) : [];
    const changedList = `${changed.length} route(s) (${changed.slice(0, 4).join(', ')}${changed.length > 4 ? '…' : ''})`;
    const wouldSupersede = changed.length > 0 ? `; would supersede ${changedList}` : '';
    if (kept?.routes && changed.length > 0 && store.supersede) {
      const key = supersedingKey(slug, periodKey, sidecar.refDate);
      const put = await store.sink.put(key, JSON.stringify(sidecar));
      if (put === 'conflict') {
        routes = kept.routes;
        note += `; CONFLICT: superseding sidecar ${key} already written with other figures; the period's current reading kept`;
      } else {
        note += `; period ${periodKey} re-read with ${changedList} changed, superseding sidecar ${put} (kept read ${kept.refDate}; this run read ${sidecar.refDate})`;
      }
    } else if (kept?.routes && kept.feedSha256 === sidecar.feedSha256) {
      routes = kept.routes;
      note += `; unchanged feed, sidecar kept (period ${periodKey} read ${kept.refDate}; this run read ${sidecar.refDate})${wouldSupersede}`;
    } else {
      note += `; CONFLICT: History sidecar ${periodKey} already written from ${kept?.feedSha256 ? 'a different feed' : 'a feed with no recorded hash'} (read ${kept?.refDate ?? '?'}; this run read ${sidecar.refDate}); sidecar kept, changes judged on this run's routes${wouldSupersede}`;
    }
  }
  return { sidecar, routes, note };
}
