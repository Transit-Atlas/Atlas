/** Refresh of one agency: fetch, gate, write artifacts and metadata (CIV-4131, split out of refresh.ts). */
import { pipelineRunDateYmd } from '../pipelineTimeZone.js';
import '../loadEnv.js';
import { putStoredJson } from '../compressedFiles.js';
import { r2ListOneLevel, r2Get, r2PutArchive, r2PutArchiveJson, r2GetArchive, r2GetArchiveBuffer, rawFeedArchiveKey, rawFeedDigest } from '../r2.js';
import { GtfsValidationError } from '../process-core.js';
import { validationErrorLines } from '../validation.js';
import { loadSupplementalFeeds, processAgencyFeeds, processConfigKey, supplementalArchiveStem, type SupplementalFeed } from '../agencyFeeds.js';
import { lastOrdinaryWeek, serviceWeekRead } from '../serviceWeekKey.js';
import { watchKeyForSlug } from '../watchedTripFlags.js';
import { extractNightServiceRoutes, type NightServiceRouteEntry } from '../nightServiceIndex.js';
import { noteAgencyIds } from '../leftOutAgencyIds.js';
import { builtFeedNamed, mapHasOtherFeed, noteFeedChange } from '../feedRecord.js';
import { secondTryLine } from '../downloadFeed.js';
import { downloadFeed, feedSetSha256, peekAgencyNames, peekFeedInfo, timetableContentKey, zipContentKey } from '../feedPeek.js';
import { refusalSettingsKey } from '../feedExpiryCheck.js';
import { todayUtcIsoDate } from '../utils.js';
import { formatOverrideUserFacingClearedLog, formatOverrideResolvedLog, reconcileExcludeRouteShortNames, routeShortNamesInGtfsZip } from '../overrideAudit.js';
import { configNames } from '../agencyIdentity.js';
import { compareStopSnapshots, formatStopAuditLog, type AuditedStop } from '../stopAudit.js';
import { feedContentsChanged, feedFileDate, feedPeriodStart, isNewFeedFile, lowerStoredFeedExpiry, candidateIsOlderThanActive, decideRefreshSkipUnchanged, rawArchiveKeyDigest, isFeedExpired, markFeedHeld, markFeedStale, stampEndedFileSeen, stampFeedRead, shouldSkipAllExpiredFeeds, shouldStampFeedMeta, stampFeedMeta, refreshedFeedExpiry, feedServiceEnd, routeLineCount, stampSupplementalFeedMeta, isPlaceholderFeedEnd, isRollingFeedEnd, stampNoFeedEnd, stampTimetableChange, stampReplacedTimetable } from '../refreshMeta.js';
import { buildHiddenRoutesForAgency } from '../hiddenRoutes.js';
import { historyV2Enabled } from '../historyV2.js';
import { historyV2InputFor } from '../historyRefreshSidecar.js';
import { historyOnlyExcludedConfig, withHistoryOnlyFeatures } from '../historyFeedConfig.js';
import { agencyShowsPublicly } from '../../shared/agencyShows.js';
import { agencyTodayYmd } from '../../shared/feedAvailability.js';
import { recordFeedCheck, type FeedCheckFields } from '../feedCheckTracking.js';
import { buildFeedCandidates, type FeedCandidate } from '../feedSourceCandidates.js';
import { resolveFeedUrl } from '../feedUrl.js';
import { ROUTE_ARTIFACT_SCHEMA_VERSION } from '../../shared/artifactSchema.js';
import { peekFeedDates, zipFileDate, feedWeekdayServicesWithoutTrips } from '../feedDates.js';
import { outputDropRefusal } from '../dropGuard.js';
import { tryArchiveHeldFeed, tryArchiveUnchangedFeed } from '../archiveIfMissing.js';
import { futureFeedHoldUntil, heldFeedSummary } from '../futureFeedHold.js';
import { resolveAgencyTimezone } from '../../shared/agencyTimezone.js';
import { acceptCalendarSwitch, carriedServiceOf, withCarriedService, type CalendarSwitchWeeks, type ServiceWindow, acceptNewPeriod, acceptSameSeason, applyOverrides, blockReason, evaluateRun, hasRedHeadwayShift, isSameFeedCalendarSwitch, summarizeArtifact, type NewPeriodSource, type SameSeasonSource } from '../releaseDiff.js';
import { agencyUploadList } from '../runArtifacts.js';
import { unchangedSkipper } from '../unchangedUploads.js';
import { keepAddedDate, rehearsesFailedDownload, restoresUsualWeek, savedLiveCopy, type SavedLiveCopy } from '../usualWeekAfterEnd.js';
import { agencyIdNotes, forceRefresh, gateChecked, gateFlags, gateOverrides, gateRegistry, gateRunPeers, readHiddenPeer, readRefreshLive, refreshLiveListed } from './state.js';
import { shownElsewhere } from '../shownOnce.js';
import { shownOnceZips } from './settleShownOnce.js';
import type { AgencyEntry, GeoJsonFc, RefreshAgencyResult } from './types.js';
import { newestArchivedRawKey, sameSeasonCheck } from './sameSeason.js';
import { newPeriodCheck } from './newPeriod.js';
import { pickFeedOrHeldCopy } from './heldFeedCopy.js';
import { heldFeedArchiveKey } from '../heldFeedArchive.js';
import { writeHistorySnapshot } from './historySnapshot.js';
import { sameWeekLiveCounts } from './sameWeekDrop.js';
import { acceptSameWeekDrop, dropIsDayCountsOnly, type SameWeekLive } from '../releaseDiffChecks.js';
import { STRETCHES_SUFFIX } from '../../shared/rules/paths.js';

/** CIV-7610: this run's agency files, sent as each agency finishes unless the stored one already has the same bytes. */
export const agencyFileUploads = unchangedSkipper({
  listTopLevel: async () => (await r2ListOneLevel('atlas/')).objects,
  put: putStoredJson,
});

export async function refreshAgency(
  agency: AgencyEntry,
  manualBaseFareOverride?: number,
  logger?: { log: (msg: string) => void },
  nightServiceCollector?: NightServiceRouteEntry[],
  /** CIV-7517: build again from this file, the one just published, because a route shown once moved to or from this agency. */
  again?: Buffer,
  /** CIV-8073: the download failed, and this saved file stands in for it. Never a check of the agency's file. */
  copy?: SavedLiveCopy,
): Promise<RefreshAgencyResult> {
  if (!agency.feedUrl) {
    return { summary: 'skipped (no feedUrl)' };
  }

  const writeLog = (msg: string) => {
    if (logger) {
      logger.log(msg);
    } else {
      process.stdout.write(msg);
    }
  };

  const download = (url: string) => downloadFeed(url, { onSecondTry: tried => writeLog(secondTryLine(agency.slug, agencyShowsPublicly(agency), tried)) });

  // Skip processing if the feed hasn't changed since last refresh.
  // Primary key: feed_end_date. Fallback: feed_version (for agencies without feed_info expiry).
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  // Whether a feed has ended is read in the agency's local date (agencyTodayYmd); `today` stays the record date.
  const expiryToday = agencyTodayYmd(agency);
  // CIV-6242: the map's week is the run date's (Toronto). The Monday refresh starts at 06:00 UTC, still Sunday from Denver west,
  // and by the local date those agencies would keep a holiday week for another week.
  const mapWeekToday = [expiryToday, pipelineRunDateYmd()].sort().at(-1)!;
  const configuredFeedUrl = resolveFeedUrl(agency.feedUrl, agency.feedApiKeyEnvVar, agency.feedApiKeyParam);
  const feedCandidates = buildFeedCandidates(configuredFeedUrl, agency.mdbFeedUrl, agency.feedFallbackUrls);
  const picked = copy ? { buf: copy.buf, peekedExpiry: copy.expiry, peekedVersion: copy.version, selectedCandidate: { kind: 'kept-copy', url: agency.feedUrl } as FeedCandidate, firstCandidateError: null } : again ? { buf: again, ...await peekFeedInfo(again).then(i => ({ peekedExpiry: i.feedExpiry, peekedVersion: i.feedVersion })), selectedCandidate: { kind: agency.lastFeedSourceKind ?? 'configured', url: agency.lastFeedSourceUrl ?? configuredFeedUrl } as FeedCandidate, firstCandidateError: null } : await pickFeedOrHeldCopy(agency, feedCandidates, { download: rehearsesFailedDownload(agency.slug) ? async () => { throw new Error('download failed (rehearsed)'); } : download, expiryToday, log: writeLog });
  const { buf, peekedExpiry, peekedVersion, selectedCandidate, firstCandidateError } = picked;
  // CIV-7983: a step that starts again reads Atlas's own copy, so it leaves this check's answer alone.
  if (!again && !copy) stampFeedRead(agency, { ownFileRead: !!buf && (selectedCandidate?.kind === 'configured' || !firstCandidateError) });

  if (!buf || !selectedCandidate) {
    const reason = firstCandidateError?.message ?? `no usable feed source for ${agency.slug}`;
    // CIV-6242, CIV-8073: a holiday or break map whose week is over is built again from the file it was made from.
    const saved = await savedLiveCopy({
      live: await readRefreshLive(agency.slug).catch(() => null),
      agency,
      todayYmd: mapWeekToday,
      getArchive: key => r2GetArchiveBuffer(`gtfs/archive/${agency.slug}/${key}.zip`),
      infoOf: peekFeedInfo,
      contentKeyOf: zipContentKey,
      weekKeyOf: async b => (await serviceWeekRead(b, undefined, { region: agency.region, skipWeekendEvents: agency.nextServiceDatesSkipWeekendEvents }))?.key ?? null,
    });
    if (saved) {
      writeLog(`\n  [warn] download unavailable (${reason}); its holiday or break map is built again from the file it was made from, ${saved.key} (${saved.ended ? 'ended' : 'runs to'} ${saved.expiry ?? 'no end date'})\n`);
      const before = structuredClone(agency);
      const result = await refreshAgency(agency, manualBaseFareOverride, logger, nightServiceCollector, undefined, saved);
      // A map that stays keeps its record too: the saved file isn't a newer one being held.
      if (!result.processed) {
        for (const key of Object.keys(agency)) delete (agency as unknown as Record<string, unknown>)[key];
        Object.assign(agency, before);
      }
      if (result.processed || result.refused) {
        // The status still says the download failed, and the last check is still the last time the agency's file was read.
        agency.feedRefreshRetryCount = before.feedRefreshRetryCount;
        markFeedStale(agency, { reason, todayYmd: today, problem: 'download' });
        if (before.lastFeedCheckAt === undefined) delete agency.lastFeedCheckAt;
        else agency.lastFeedCheckAt = before.lastFeedCheckAt;
        if (result.processed) keepAddedDate(agency, before.lastRefreshedAt);
        return { ...result, savedCopy: { reason, ended: saved.ended, expiry: saved.expiry } };
      }
    }
    markFeedStale(agency, { reason, todayYmd: today, problem: 'download' });
    writeLog(`\n  [warn] refresh unavailable (${reason}) — retaining the last good artifact\n`);
    return { summary: `stale (feed unavailable: ${reason})`, stale: true, noUsableSource: reason };
  }
  if (selectedCandidate.kind !== 'kept-copy' && (selectedCandidate.kind !== 'configured' || selectedCandidate.url !== configuredFeedUrl)) {
    writeLog(`\n  [info] using ${selectedCandidate.kind} source: ${selectedCandidate.url}\n`);
  }

  agency.lastFeedSourceKind = selectedCandidate.kind;
  try {
    const sourceUrl = new URL(selectedCandidate.url);
    if (agency.feedApiKeyEnvVar) sourceUrl.searchParams.delete(agency.feedApiKeyParam ?? 'api_key');
    agency.lastFeedSourceUrl = sourceUrl.toString();
  } catch {
    agency.lastFeedSourceUrl = selectedCandidate.url;
  }

  const peekedDates = await peekFeedDates(buf, agency.excludeRouteShortNames, { withoutRoutes: agency.endDateWithoutRoutes, todayYmd: expiryToday });
  // CIV-5982: whether the feed has ended is read as the rebuild reads it (feedServiceEnd), not from the raw latest date.
  // A kept copy (heldFeedCopy) carries no dates of its own to re-read, so it keeps the expiry it was picked with.
  const peekedServiceEnd = peekedDates.feedExpiry ? feedServiceEnd(peekedDates, expiryToday) : peekedExpiry;
  // The check records the zip's own latest date while it runs (a placeholder cap would move every day).
  if (!again && !copy) recordFeedCheck(agency as FeedCheckFields, { feedExpiry: isFeedExpired(peekedServiceEnd, expiryToday) ? peekedServiceEnd : peekedExpiry, todayYmd: today, expiryTodayYmd: expiryToday });

  if (peekedServiceEnd && isFeedExpired(peekedServiceEnd, expiryToday)) {
    const expDate = `${peekedServiceEnd.slice(0, 4)}-${peekedServiceEnd.slice(4, 6)}-${peekedServiceEnd.slice(6, 8)}`;
    const daysAgo = Math.round((Date.now() - new Date(expDate).getTime()) / 86_400_000);
    writeLog(`\n  [warn] feed expired ${daysAgo}d ago (${expDate}) — update the feedUrl\n  `);
  }

  // CIV-7321: agency ids the config leaves out or doesn't name are reported when they appear or gain routes. Report only.
  // A copy Atlas kept is an older file, so it isn't compared.
  if (selectedCandidate.kind !== 'kept-copy' && !again) {
    // CIV-7788: in place of its earlier ones: a step that starts again (mapHasOtherFeed) finds the same changes twice.
    const changes = (await noteAgencyIds(agency, buf)).map(change => ({ slug: agency.slug, ...change }));
    if (changes.length) agencyIdNotes.splice(0, Infinity, ...agencyIdNotes.filter(note => note.slug !== agency.slug), ...changes);
  }

  // #1144: a timetable that hasn't started waits while the current one still runs. The zip is
  // archived and the agency marked, so the run on its start date (heldFeedsDue) processes it.
  const { feedStart: peekedStart, feedExpiry: peekedCalendarEnd, feedInfoEnd: peekedFeedInfoEnd, calendarOnlyEnd: peekedCalendarOnlyEnd, blanketYearEnd: peekedBlanketYearEnd } = peekedDates;
  const peekedPeriodStart = feedPeriodStart(peekedDates);
  const heldUntil = futureFeedHoldUntil({ feedStart: peekedStart, todayYmd: expiryToday, liveFeedExpiry: agency.lastFeedExpiry });
  if (heldUntil) {
    agency.heldFeedStart = heldUntil;
    await tryArchiveHeldFeed(agency.slug, buf, peekedExpiry, peekedVersion, writeLog);
    writeLog(`\n  [info] ${heldFeedSummary(heldUntil)}\n  `);
    return { summary: heldFeedSummary(heldUntil) };
  }

  const hasSupplementals = (agency.supplementalFeedUrls?.length ?? 0) > 0;
  const supplementalFeeds: Array<SupplementalFeed & {
    feedExpiry: string | null;
    feedVersion: string | null;
  }> = [];

  // Download and inspect every part before rebuilding anything. A primary feed
  // can be expired while a supplemental feed is still current, so only skip
  // when all dated parts have ended.
  if (hasSupplementals) {
    let loaded: SupplementalFeed[];
    try {
      loaded = await loadSupplementalFeeds(agency, download);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      markFeedStale(agency, { reason, todayYmd: today, problem: 'supplemental' });
      writeLog(`\n  [warn] ${reason} — retaining the last good artifact\n`);
      return { summary: `stale (${reason})`, stale: true };
    }
    for (const feed of loaded) {
      const { feedExpiry, feedVersion } = await peekFeedInfo(feed.buf);
      supplementalFeeds.push({ ...feed, feedExpiry, feedVersion });
    }
  }

  const ends = [peekedServiceEnd, ...supplementalFeeds.map(feed => feed.feedExpiry)];
  const allExpired = shouldSkipAllExpiredFeeds(ends, expiryToday);
  const sameFile = rawFeedDigest(buf) === rawArchiveKeyDigest(agency.lastRawArchiveKey) || (!!agency.lastFeedContentKey && zipContentKey(buf) === agency.lastFeedContentKey);
  // CIV-6242: a holiday or break map whose file has ended is built once more, from that same file, with its usual week.
  // CIV-7517: so is one that gains or loses a route shown once.
  const ordinaryWeek = peekedServiceEnd && (again ? allExpired : shouldSkipAllExpiredFeeds(ends, mapWeekToday) && restoresUsualWeek({
    // A live map that can't be read leaves the agency as any other ended one; the run's closing list names it.
    liveUnusual: (await readRefreshLive(agency.slug).catch(() => null))?.unusualWeek,
    ends,
    todayYmd: mapWeekToday,
    sameFile,
  })) ? await lastOrdinaryWeek(buf, peekedServiceEnd, { region: agency.region, skipWeekendEvents: agency.nextServiceDatesSkipWeekendEvents }).catch(() => null) : null;
  const usualAfterEnd = ordinaryWeek != null;
  if (usualAfterEnd) writeLog(`\n  [info] the timetable ended ${peekedServiceEnd}${again ? '' : ' on a holiday or break week'}: built again from its last ordinary week, ${ordinaryWeek}\n`);

  if (!forceRefresh && !usualAfterEnd && allExpired) {
    const reason = `all available feeds expired (latest ${peekedServiceEnd ?? 'unknown'})`;
    markFeedStale(agency, { reason, todayYmd: today });
    if (!again) stampEndedFileSeen(agency, { end: peekedServiceEnd, start: peekedPeriodStart, sameFile });
    // CIV-3926: an ended feed newer than the timetable on show ends that timetable too.
    if (!hasSupplementals && stampReplacedTimetable(agency, { candidateExpiry: peekedExpiry, candidateStart: peekedPeriodStart })) {
      writeLog(`\n  [warn] the timetable on show was replaced by one that ended ${peekedExpiry}; recorded as ended\n`);
    }
    writeLog(`\n  [warn] ${reason} — retaining the last good artifact\n`);
    return { summary: `stale (${reason})`, stale: true };
  }

  if (!forceRefresh && candidateIsOlderThanActive({
    candidateExpiry: peekedExpiry, candidateStart: peekedPeriodStart, existingExpiry: agency.lastFeedExpiry,
    existingStart: agency.lastFeedStart, existingObtainedAt: agency.feedObtainedAt,
    existingPeekedExpiry: agency.lastPeekedExpiry, recordedAt: agency.lastRefreshedAt, todayYmd: today,
  })) {
    writeLog(`\n  [warn] downloaded feed is older than the active snapshot (${peekedExpiry ?? 'unknown'} < ${agency.lastFeedExpiry}); keeping the active snapshot\n  `);
    return { summary: `skipped (older feed: ${peekedExpiry ?? 'unknown'})` };
  }

  // #1429: one "did the feed change" answer, from the zip's contents when recorded, for the obtained
  // date, the review flag and the override note below (the skip check reads the same keys).
  const feedContentKey = zipContentKey(buf);
  // CIV-3115: the timetable's own key (trips and stop times), for when it last changed.
  const timetableKey = timetableContentKey(buf);
  const feedDigest = rawFeedDigest(buf);
  const contentsChanged = feedContentsChanged({
    contentKey: feedContentKey, lastFeedContentKey: agency.lastFeedContentKey,
    zipDigest: feedDigest, lastRawArchiveKey: agency.lastRawArchiveKey,
  })?.changed ?? null;
  // CIV-1011 safeguard: when Atlas first obtained this file. A new file is obtained today; an
  // unchanged one keeps its recorded date, else the zip's own date (#1253).
  const newFile = isNewFeedFile(agency, peekedExpiry, peekedVersion, contentsChanged);
  // The run date in the pipeline's time zone, as the picker's anchor reads it (CIV-1101), not UTC `today`.
  const runDate = pipelineRunDateYmd();
  const feedObtainedAt = feedFileDate({
    newFile, runDate, feedObtainedAt: agency.feedObtainedAt,
    zipDate: newFile || agency.feedObtainedAt ? null : await zipFileDate(buf, runDate),
  });
  // CIV-1011 stage 4: the week the map reads moves with the run date, so an unchanged zip whose
  // picked week moved is reprocessed.
  // #2127: an agency named in a watched-speed entry also reprocesses when its entries changed, so the warning marks reach it.
  const weekRead = await serviceWeekRead(buf, ordinaryWeek ?? undefined, { region: agency.region, skipWeekendEvents: agency.nextServiceDatesSkipWeekendEvents });
  const baseWeek = weekRead?.key ?? null;
  const watchKey = watchKeyForSlug(agency.slug);
  const serviceWeek = baseWeek && watchKey ? `${baseWeek}+w${watchKey}` : baseWeek;
  // CIV-5468: a change to the agency's processing settings reprocesses an unchanged feed.
  const configKey = processConfigKey(agency);
  const skipDecision = decideRefreshSkipUnchanged({
    forceRefresh: forceRefresh || usualAfterEnd || !!again || copy?.ended === false,
    hasSupplementals,
    feedExpired: isFeedExpired(peekedServiceEnd, expiryToday),
    peekedExpiry,
    peekedVersion,
    lastFeedExpiry: agency.lastFeedExpiry,
    lastPeekedExpiry: agency.lastPeekedExpiry,
    lastFeedVersion: agency.lastFeedVersion,
    referenceDateFromRunDate: agency.referenceDateFromRunDate,
    serviceWeek,
    lastServiceWeek: agency.lastServiceWeek,
    historyDue: !!agency.historyWaiting && !!weekRead && !weekRead.unusual,
    zipDigest: feedDigest,
    lastRawArchiveKey: agency.lastRawArchiveKey,
    archivedRawKey: rawArchiveKeyDigest(agency.lastRawArchiveKey) ? null : await newestArchivedRawKey(agency, expiryToday),
    contentKey: feedContentKey,
    lastFeedContentKey: agency.lastFeedContentKey,
    configKey,
    lastConfigKey: agency.lastProcessConfigKey,
  });
  if (skipDecision.skip) {
    // A current feed can still have a legacy processed artifact. Do not let
    // skip-if-unchanged preserve an artifact that the PMTiles builder cannot
    // safely consume.
    let artifactNeedsReprocess = false;
    let builtFeed: string | null = null;
    try {
      const artifact = await r2Get(`atlas/${agency.slug}.json`);
      if (!artifact) {
        artifactNeedsReprocess = true;
      } else {
        const parsed = JSON.parse(artifact) as { atlasSchemaVersion?: number; builtFrom?: unknown };
        artifactNeedsReprocess = parsed.atlasSchemaVersion !== ROUTE_ARTIFACT_SCHEMA_VERSION;
        builtFeed = builtFeedNamed(parsed);
      }
    } catch {
      artifactNeedsReprocess = true;
    }
    if (mapHasOtherFeed(agency, builtFeed, feedContentKey, writeLog)) return refreshAgency(agency, manualBaseFareOverride, logger, nightServiceCollector);
    if (!artifactNeedsReprocess) {
      await tryArchiveUnchangedFeed(agency.slug, buf, peekedExpiry, peekedVersion, writeLog);
      // The feed is unchanged, but the expiry rule may not be (CIV-443): record what it gives now.
      const previousExpiry = lowerStoredFeedExpiry(agency, {
        feedInfoEnd: peekedFeedInfoEnd ?? null, calendarEnd: peekedCalendarEnd ?? null, calendarOnlyEnd: peekedCalendarOnlyEnd ?? null, todayYmd: todayUtcIsoDate(),
      });
      // CIV-6256: once the routes that set the end have all ended, the end is the whole file's again, a later date the line above never raises to.
      if (agency.endDateWithoutRoutes?.length) agency.lastFeedExpiry = refreshedFeedExpiry({ feedExpiry: peekedFeedInfoEnd ?? null, peekedExpiry: peekedCalendarEnd ?? null, todayYmd: todayUtcIsoDate(), calendarOnlyEnd: peekedCalendarOnlyEnd }) ?? agency.lastFeedExpiry;
      if (previousExpiry) writeLog(`\n  [info] recorded expiry ${previousExpiry} -> ${agency.lastFeedExpiry} (the feed's own end date under today's rule)\n  `);
      // CIV-3115: an unchanged feed still records whether it gives an end date and when its timetable last changed.
      stampNoFeedEnd(agency, isPlaceholderFeedEnd(peekedFeedInfoEnd ?? null, peekedCalendarEnd ?? null, todayUtcIsoDate(), peekedCalendarOnlyEnd ?? null, peekedBlanketYearEnd), undefined, undefined, isRollingFeedEnd(peekedFeedInfoEnd, peekedCalendarOnlyEnd, peekedBlanketYearEnd));
      stampTimetableChange(agency, timetableKey, runDate, feedObtainedAt);
      return { summary: skipDecision.reason };
    }
    writeLog(`\n  ${agency.slug.padEnd(12)} ... reprocessing (current feed, legacy or missing route artifact)\n`);
  }

  // A drop-guard refusal must leave the agency's metadata exactly as it was.
  const agencyBeforeRebuild = structuredClone(agency);
  const clearedOverrideNote = noteFeedChange(agency, peekedExpiry, peekedVersion, contentsChanged);
  if (clearedOverrideNote) {
    writeLog(`\n  ${formatOverrideUserFacingClearedLog(agency.slug)}\n  `);
  }

  // When the feed file changed, warn if excluded routes may no longer need overrides.
  if (agency.excludeRouteShortNames?.length) {
    const present = await routeShortNamesInGtfsZip(buf);
    const { resolved } = reconcileExcludeRouteShortNames(present, agency.excludeRouteShortNames);
    if (resolved.length > 0) {
      writeLog(`\n  ${formatOverrideResolvedLog(agency.slug, resolved, agency.issueUrl)}\n  `);
    }
  }

  let primary;
  try {
    // Main feed plus every supplemental (e.g. a separate rail zip), merged and
    // schema-stamped in one shared place. Skip-if-unchanged only checks the
    // primary feed; supplemental feeds always reprocess.
    primary = await processAgencyFeeds(buf, supplementalFeeds, agency, {
      manualBaseFare: manualBaseFareOverride,
      fileDate: feedObtainedAt,
      ...(ordinaryWeek ? { serviceAnchor: ordinaryWeek } : {}),
      // Soft: skip this agency rather than aborting the whole weekly refresh.
      // process CLI fails hard unless --force.
      force: false,
    });
  } catch (err) {
    if (err instanceof GtfsValidationError) {
      writeLog(`  [warn] GTFS validation failed (${err.report.errors} error(s)) — skipping update\n`);
      // CIV-3620 (#2047): name each error, so a stale agency's cause can be read from the run log (Duluth failed 7 runs with no detail).
      for (const line of validationErrorLines(err.report)) writeLog(`    ${line}\n`);
      // Do not stamp lastFeed* — leave previous metadata so a later good feed can run.
      markFeedStale(agency, { reason: `GTFS validation failed (${err.report.errors} error(s))`, todayYmd: today, problem: 'invalid' });
      return { summary: 'stale (GTFS validation failed)', stale: true };
    }
    throw err;
  }
  for (const { url, featureCount: suppCount } of primary.supplementalFeatureCounts) {
    writeLog(`\n    ↳ ${url.slice(url.lastIndexOf('/') + 1)} +${suppCount} features`);
  }
  if (primary.supplementalFeatureCounts.length) writeLog('\n    ');

  const { geojson, corridorsGeojson, stopsJson, tripsJson, stopsMetaJson, timetableJson, sectionsJson, stopEdgesJson, stretchesJson, featureCount } = primary;
  const { feedExpiry, feedVersion, timezone } = primary;
  agency.feedQuality = primary.feedQuality;
  agency.timezone = resolveAgencyTimezone(timezone, agency);

  // Stop points count as features, so check route lines too: a stops-only result was
  // stamped "current" with 0 routes (#634).
  const noRoutes = featureCount === 0 || routeLineCount(geojson) === 0;
  if (noRoutes) {
    // Do not stamp lastFeedExpiry / lastFeedVersion / lastRefreshedAt — that made
    // skip-if-unchanged treat a permanently-empty extract as "healthy" and never retry.
    const reason = featureCount === 0 ? 'pipeline produced 0 features' : 'pipeline produced 0 route lines';
    writeLog(`  [warn] ${reason} — retaining the last good artifact (flex/microtransit feed?)\n`);
    markFeedStale(agency, { reason, todayYmd: today, problem: 'no-routes' });
    return { summary: `stale (${reason})`, stale: true };
  }

  // Release diff gate (shared with reprocess and publish): checked before
  // anything is written, so a refused agency keeps its live artifacts, archive
  // and metadata unchanged.
  const next = summarizeArtifact(geojson, stopsJson, agency.slug);
  // Dates of the routes Atlas keeps (excluded routes' services left out, #1140), for the gate and the
  // recorded expiry. lastPeekedExpiry stays the raw zip's, which the next refresh compares against.
  const { feedStart, feedExpiry: keptCalendarExpiry, calendarOnlyEnd, blanketYearEnd, feedContact } = await peekFeedDates(buf, agency.excludeRouteShortNames, { withoutRoutes: agency.endDateWithoutRoutes, todayYmd: expiryToday });
  // The end this refresh records (#1304): an expired feed is refused here and keeps its live file.
  const serviceEnd = refreshedFeedExpiry({ feedExpiry, peekedExpiry, todayYmd: todayUtcIsoDate(), calendarExpiry: keptCalendarExpiry, calendarOnlyEnd });
  const service: ServiceWindow = { start: feedStart, end: serviceEnd, ...(usualAfterEnd ? { usualAfterEnd: serviceEnd } : {}), calendarEnd: keptCalendarExpiry, feedInfoEnd: feedExpiry, liveFeedExpiry: agencyBeforeRebuild.lastFeedExpiry, shownElsewhere: shownElsewhere(agency.slug, gateRegistry), contact: feedContact, weekdayWithoutTrips: await feedWeekdayServicesWithoutTrips(buf, expiryToday) };
  let agencyFlags = await evaluateRun({
    candidates: [{
      slug: agency.slug,
      next,
      service,
      // CIV-3282: the feed must be this agency's (its stops around the configured center, its agency_name one of ours).
      home: { center: agency.center, names: configNames(agency as unknown as Record<string, unknown>), feedAgencyNames: await peekAgencyNames(buf, agency.agencyId) },
    }],
    getLive: readRefreshLive,
    getHiddenLive: readHiddenPeer,
    liveListed: await refreshLiveListed(),
    registry: gateRegistry,
    todayYmd: expiryToday,
    allowMissingLive: true,
    extraPeers: [...gateRunPeers],
  });
  // CIV-2335: a red headway-shift that matches the agency's feed from the same date last year is the
  // season changing (ski, school terms), so it goes through as yellow; with no such feed it stays held.
  let sameSeason: SameSeasonSource | null = null;
  if (hasRedHeadwayShift(agencyFlags, agency.slug)) {
    sameSeason = await sameSeasonCheck(agency, next, writeLog);
    if (sameSeason) agencyFlags = acceptSameSeason(agencyFlags, agency.slug, sameSeason);
  }
  // CIV-5219 (Ryan, 2026-12-12: "But 1"): a red headway-shift whose new schedule has a different date range from the
  // live one and has started is the agency's new schedule: it goes through as yellow, listed. The same period stays held.
  // CIV-5547: the same file as the live figures, read for another week, is the feed's own calendar switching (a
  // university break or term): its headway-shift goes through as yellow too. Drops still hold.
  let calendarSwitch: CalendarSwitchWeeks | null = null;
  if (hasRedHeadwayShift(agencyFlags, agency.slug) && isSameFeedCalendarSwitch({
    liveDigest: rawArchiveKeyDigest(agencyBeforeRebuild.lastRawArchiveKey), nextDigest: feedDigest,
    liveWeek: agencyBeforeRebuild.lastServiceWeek, nextWeek: serviceWeek,
    liveTimetableKey: agencyBeforeRebuild.lastTimetableKey, nextTimetableKey: timetableKey,
  })) {
    calendarSwitch = { live: String(agencyBeforeRebuild.lastServiceWeek), next: String(serviceWeek) };
    agencyFlags = acceptCalendarSwitch(agencyFlags, agency.slug, calendarSwitch);
    writeLog(`\n  [info] same feed file, calendar moved (week ${agencyBeforeRebuild.lastServiceWeek} -> ${serviceWeek}): headway-shift let through\n  `);
  }
  let newPeriod: NewPeriodSource | null = null;
  if (hasRedHeadwayShift(agencyFlags, agency.slug)) {
    newPeriod = await newPeriodCheck(agencyBeforeRebuild, buf, expiryToday, writeLog);
    if (newPeriod) agencyFlags = acceptNewPeriod(agencyFlags, agency.slug, newPeriod);
  }
  // CIV-4814: a drop only in a day's departures or stops served may be the live output's week, not the feed: read the
  // live feed again on this run's week, and refuse only if the drop holds there.
  let sameWeek: SameWeekLive | null = null;
  const liveForDrop = agencyFlags.some(f => f.slug === agency.slug && f.flag === 'drop' && f.level === 'red') ? await readRefreshLive(agency.slug) : null;
  if (liveForDrop && dropIsDayCountsOnly(liveForDrop.counts, next.counts)) {
    sameWeek = await sameWeekLiveCounts(agency, agencyBeforeRebuild.lastRawArchiveKey, primary.serviceWeekStart, writeLog);
    if (sameWeek) agencyFlags = acceptSameWeekDrop(agencyFlags, agency.slug, sameWeek, next.counts);
  }
  gateChecked.push(agency.slug);
  gateFlags.push(...agencyFlags);
  const dropRefusal = blockReason(agency.slug, applyOverrides(agencyFlags, gateOverrides));
  if (dropRefusal) {
    for (const key of Object.keys(agency)) delete (agency as unknown as Record<string, unknown>)[key];
    Object.assign(agency, agencyBeforeRebuild);
    agency.refusedFeedSha256 = feedSetSha256([buf, ...supplementalFeeds.map(feed => feed.buf)]);
    // CIV-5462: say so in the status, and whether the kept timetable has already ended.
    markFeedHeld(agency, expiryToday);
    // CIV-5960: under these settings; a later config change lets the daily expiry check try the same zips again.
    agency.refusedConfigKey = refusalSettingsKey(agency);
    writeLog(`  [warn] refused: ${dropRefusal} — retaining the live artifact\n`);
    // CIV-5219: keep the held zip in the private archive, apart from the published ones, so a hold can be read later.
    const heldKey = heldFeedArchiveKey(agency.slug, rawFeedArchiveKey(feedExpiry ?? peekedExpiry, feedVersion ?? peekedVersion, buf));
    // The saved copy of the live map's own file is archived already, and no newer file is being held.
    if (!copy) try {
      await r2PutArchive(heldKey, buf, 'application/zip');
    } catch (err) {
      writeLog(`  [warn] held zip not archived (${heldKey}): ${err instanceof Error ? err.message : err}\n`);
    }
    return { summary: `refused (${dropRefusal})`, refused: true };
  }
  gateRunPeers.push({ slug: agency.slug, summary: next });
  // publish-data-release reads this to let the same release through (it has no archive access).
  if (sameSeason) agency.sameSeasonMatch = { ...sameSeason, refreshedAt: todayUtcIsoDate() };
  else delete agency.sameSeasonMatch;
  if (newPeriod) agency.newPeriodMatch = { ...newPeriod, refreshedAt: todayUtcIsoDate() };
  else delete agency.newPeriodMatch;
  if (calendarSwitch) agency.calendarSwitchMatch = { ...calendarSwitch, refreshedAt: todayUtcIsoDate() };
  else delete agency.calendarSwitchMatch;
  if (usualAfterEnd && serviceEnd) agency.usualWeekAfterEnd = serviceEnd;
  else delete agency.usualWeekAfterEnd;
  if (sameWeek && !outputDropRefusal(sameWeek.counts, next.counts)) agency.sameWeekDrop = { ...sameWeek, forCounts: next.counts };
  else delete agency.sameWeekDrop;

  const currentStops = (JSON.parse(stopsMetaJson) as { stops?: AuditedStop[] }).stops ?? [];
  const stopBaselineKey = `stops-meta/${agency.slug}/latest.json`;
  let previousStops: AuditedStop[] | null = null;
  try {
    const raw = await r2GetArchive(stopBaselineKey);
    if (raw) previousStops = (JSON.parse(raw) as { stops?: AuditedStop[] }).stops ?? null;
  } catch { /* first audit run for this agency */ }
  if (previousStops) writeLog(`  ${formatStopAuditLog(agency.slug, compareStopSnapshots(previousStops, currentStops))}\n`);

  // CIV-5043: the one upload list, shared with process-gtfs (CIV-3205).
  const uploads = agencyUploadList(agency.slug, {
    // CIV-6050: with the lines out for a holiday or a break, so a later file without them is held.
    '': withCarriedService(geojson, carriedServiceOf(await readRefreshLive(agency.slug), next, service)), '-stops': stopsJson, '-corridors': corridorsGeojson, '-trips': tripsJson, '-stops-meta': stopsMetaJson,
    '-sections': sectionsJson, '-stop-edges': stopEdgesJson, '-timetable': timetableJson,
    [STRETCHES_SUFFIX]: stretchesJson,
  }).map(([key, body]) => agencyFileUploads.put(key, body));
  // We no longer store the full artifact URLs in index.json (they are derived from slug + R2_PUBLIC_URL).
  // The uploads still happen so the files exist on R2.
  await Promise.all(uploads);
  const stopsSnapshot = JSON.stringify({ generatedAt: new Date().toISOString(), stops: currentStops });
  const stopSnapshotKey = `stops-meta/${agency.slug}/${feedExpiry ?? feedVersion ?? peekedExpiry ?? peekedVersion ?? today}.json`;
  await Promise.all([
    r2PutArchiveJson(stopSnapshotKey, stopsSnapshot),
    r2PutArchiveJson(stopBaselineKey, stopsSnapshot),
  ]);

  // Archive the raw zip to the private atlas-archive bucket, keyed by service end date.
  const archiveStem = rawFeedArchiveKey(feedExpiry ?? peekedExpiry, feedVersion ?? peekedVersion, buf);
  const archiveKey = archiveStem;
  if (shownOnceZips.has(agency.slug)) shownOnceZips.set(agency.slug, buf);
  if (archiveKey) {
    await r2PutArchive(`gtfs/archive/${agency.slug}/${archiveKey}.zip`, buf, 'application/zip');
  }
  // Archive each supplemental zip too, so reprocess can rebuild from the exact inputs (#630).
  const supplementalMeta = await Promise.all(supplementalFeeds.map(async (feed, index) => {
    const rawArchiveKey = rawFeedArchiveKey(feed.feedExpiry, feed.feedVersion, feed.buf);
    await r2PutArchive(`gtfs/archive/${supplementalArchiveStem(agency.slug, index)}/${rawArchiveKey}.zip`, feed.buf, 'application/zip');
    return { feedExpiry: feed.feedExpiry, feedVersion: feed.feedVersion, rawArchiveKey };
  }));
  if (shouldStampFeedMeta(featureCount)) {
    stampFeedMeta(agency, {
      feedExpiry,
      feedVersion,
      peekedExpiry,
      peekedVersion,
      todayYmd: todayUtcIsoDate(),
      calendarExpiry: keptCalendarExpiry,
      calendarOnlyEnd,
      blanketYearEnd,
      listingEnd: primary.listingEnd,
      resumeDate: primary.resumeDate,
      temporaryService: primary.temporaryService,
      temporaryWeekend: primary.temporaryWeekend,
      blankStopTimes: primary.blankStopTimes,
      serviceWeek,
      feedObtainedAt,
      feedStart: peekedPeriodStart,
      serviceStart: peekedStart ?? null,
      timetableKey,
      runDate,
      rawArchiveKey: archiveKey,
      contentKey: feedContentKey,
      configKey,
    });
    stampSupplementalFeedMeta(agency, supplementalMeta);
    // The figures are new, the timetable isn't: it has still ended, and the next check still looks for a newer file.
    if (usualAfterEnd) markFeedStale(agency, { reason: `all available feeds expired (latest ${peekedServiceEnd ?? 'unknown'})`, todayYmd: today });
  }

  // Write a compact headway snapshot for history tracking (all agencies with a feedUrl).
  // CIV-5450: routes the map leaves out only so they aren't drawn twice (KCM's streetcars) get their own pass, at the map's
  // reference date, and join History's features only; the map's files above are already built without them.
  // CIV-6050: nothing is saved from a holiday or break week: the last ordinary reading stays, and historyWaiting has
  // the next ordinary week processed and saved even where nothing else moved.
  if (again) {
    writeLog('  history: not saved again, only a route shown once moved (CIV-7517)\n');
  } else if (primary.unusualWeek) {
    writeLog(`  history: not saved, a ${primary.unusualWeek} week (${serviceWeek ?? primary.serviceWeekStart}); the last ordinary reading stays\n`);
    agency.historyWaiting = primary.unusualWeek;
  } else {
    delete agency.historyWaiting;
    const historyOnly = historyOnlyExcludedConfig(agency);
    const extra = historyOnly ? await processAgencyFeeds(buf, [], historyOnly, { referenceDate: primary.referenceDate, fileDate: feedObtainedAt, force: false }) : null;
    const historyFeatures = extra
      ? withHistoryOnlyFeatures((JSON.parse(geojson) as GeoJsonFc).features, primary.featureSources, (JSON.parse(extra.geojson) as GeoJsonFc).features)
      : null;
    if (extra) writeLog(`  history: +${historyFeatures!.features.length - primary.featureSources.reduce((n, f) => n + f.count, 0)} features from the routes the map leaves out (CIV-5450)\n`);
    const historyGeojson = historyFeatures ? JSON.stringify({ type: 'FeatureCollection', features: historyFeatures.features }) : geojson;
    const historyPrimary = historyFeatures ? { ...primary, featureSources: historyFeatures.featureSources } : primary;
    const historyNoTrip = extra ? { ...(primary.noTripPeriodsByRoute ?? {}), ...(extra.noTripPeriodsByRoute ?? {}) } : primary.noTripPeriodsByRoute;
    const histResult = await writeHistorySnapshot(agency.slug, historyGeojson, feedExpiry, feedVersion, historyV2Enabled(process.env.ATLAS_HISTORY_V2) ? historyV2InputFor(historyPrimary, buf, supplementalFeeds, agency) : undefined, historyNoTrip);
    writeLog(`  history: ${histResult}\n`);
  }

  if (nightServiceCollector) {
    const parsedFeatures = (JSON.parse(geojson) as GeoJsonFc).features as
      Parameters<typeof extractNightServiceRoutes>[3];
    nightServiceCollector.push(
      ...extractNightServiceRoutes(agency.slug, agency.name, agency.region ?? null, parsedFeatures),
    );
  }

  const kb = Math.round(Buffer.byteLength(geojson) / 1024);
  return {
    summary: `${featureCount} features, ${kb} KB`,
    processed: true,
    hiddenRoutes: buildHiddenRoutesForAgency(agency, geojson),
  };
}
