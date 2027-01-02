/**
 * Pure helpers for refresh.ts feed-metadata stamping.
 * Separated so unit tests can cover stamp decisions without R2.
 */
import { addYearsYmd, isExpiredFeedExpiry, isYmd, type SupplementalFeedMeta, type TemporaryWeekend } from '../shared/feedAvailability.js';
import { PLACEHOLDER_EXPIRY_YEARS } from '../shared/rules/limits.js';

/** CIV-7983: what stopped a check: no download, a supplemental file missing, a file with errors, or one that makes no routes. */
export type FeedCheckProblem = 'download' | 'supplemental' | 'invalid' | 'no-routes';

export interface FeedMetaFields {
  lastFeedExpiry?: string | null;
  /** CIV-1011 stage 4: the picked week's key at the last refresh (serviceWeekKey). */
  lastServiceWeek?: string | null;
  /** CIV-6050: the last processing read a holiday or break week, so History still has the reading before it; gone once an ordinary week is saved. */
  historyWaiting?: 'holiday' | 'break';
  /** When Atlas first obtained the current main feed file (YYYYMMDD); the listing-end safeguard reads it. */
  feedObtainedAt?: string | null;
  /** CIV-1011: the date most routes stopped being listed with nothing replacing them (YYYYMMDD); the agency shows Ryan's notice. Absent otherwise. */
  listingEndedOn?: string | null;
  /** CIV-5221: the earliest date (YYYYMMDD) a line paused in the read week runs again; the daily feed check refreshes the agency then. Absent when none is paused. */
  nextResumeDate?: string | null;
  /** CIV-6069: most of its usual weekday lines are on a temporary schedule this week; the agency's note reads it. Absent otherwise. */
  temporaryService?: boolean;
  /** CIV-6069: that schedule's last day (YYYY-MM-DD); always there with `temporaryService`. */
  temporaryUntil?: string;
  /** CIV-7694: the same for its Saturday and Sunday, each with its last day; Atlas Studio reads it. Absent when neither is. */
  temporaryWeekend?: TemporaryWeekend;
  /** CIV-7339: its file leaves the time blank at some stops and Atlas doesn't fill it in; the refresh keeps it, Atlas Studio reads it. */
  blankStopTimes?: true;
  /** The feed's own latest service date, uncapped. lastFeedExpiry caps placeholder dates, so it can't detect an unchanged feed (#688). */
  lastPeekedExpiry?: string | null;
  /** The live feed's period start (feedPeriodStart), so a later-starting feed with an earlier end reads as newer (#1359). */
  lastFeedStart?: string | null;
  /**
   * CIV-6671: the live feed's first calendar service date (peekFeedDates' feedStart), the start the refresh's own future-feed
   * hold and gate read. The publish gate reads it too, so the two never disagree; feed_info's start can name a later season in
   * a zip that also carries today's (exo trains, Dec 2026: feed_info 20270104, calendar from 20261207).
   */
  lastServiceStart?: string | null;
  lastFeedVersion?: string | null;
  /** Archive key of the zip the live artifacts came from; its hash decides "unchanged" (#1423). */
  lastRawArchiveKey?: string | null;
  /** #1423: the processed zip's content key (zipContentKey); decides "unchanged" before the byte hash. */
  lastFeedContentKey?: string | null;
  /**
   * CIV-5468: a key of the agency's processing settings (processConfigKey) at its last processing, so a settings change
   * reprocesses an unchanged feed (TTC 63's split-trip join, added 2026-12-09, never reached the map). Absent on meta
   * written before it; then a settings change waits for the next feed or week change, as before.
   */
  lastProcessConfigKey?: string | null;
  lastRefreshedAt?: string | null;
  /** CIV-8073: the day a saved copy of the same file was built again, which lastRefreshedAt doesn't say (keepAddedDate). Read through mapBuiltAt; absent after an ordinary refresh. */
  copyBuiltAt?: string;
  lastFeedCheckAt?: string | null;
  feedRefreshStatus?: FeedRefreshStatus;
  feedRefreshError?: string | null;
  feedRefreshErrorAt?: string | null;
  feedRefreshRetryCount?: number;
  /** CIV-7983: why the last check couldn't read the agency's own file or build a map from it (FeedCheckProblem); absent after a check that could. */
  feedCheckProblem?: FeedCheckProblem;
  /** CIV-7983: the end (YYYYMMDD) of a newer file than the one on show that has itself ended, as last read; cleared once a feed is processed. */
  endedFileSeen?: string;
  lastSupplementalFeeds?: SupplementalFeedMeta[];
  /** A fetched timetable starting on this date waits until then (#1144); cleared once one is processed. */
  heldFeedStart?: string | null;
  /** CIV-1223: the zips the release gate last refused (feedSetSha256); cleared once a feed is processed. */
  refusedFeedSha256?: string | null;
  /** CIV-5460: the day the gate first refused this agency's newer feed (YYYYMMDD); cleared with refusedFeedSha256. */
  refusedSince?: string | null;
  /** CIV-5960: the settings (refusalSettingsKey: processing, mode overrides, gate approvals) the gate refused that feed under; cleared with refusedFeedSha256. */
  refusedConfigKey?: string | null;
  /** CIV-3115: the feed gives no real end date (isPlaceholderFeedEnd); absent otherwise. */
  noFeedEnd?: boolean;
  /** CIV-4140: noFeedEnd set by hand for a feed whose far-future feed_info end is a placeholder the rule can't see. Holds
   * while the recorded expiry is still this date; a feed with any other end goes back to the rule. */
  noFeedEndFor?: string;
  /** CIV-6256 (Athens, Ohio): routes left out when the schedule's end date is read, by short name or, with none, long name (feedDates.ts routesSettingEndDate). */
  endDateWithoutRoutes?: string[];
  /** CIV-5548: noFeedEnd because feed_info's end rolls ahead of a blanket-year calendar (isRollingFeedEnd); absent otherwise. */
  noFeedEndRolling?: boolean;
  /** CIV-3115: the timetable's content key (timetableContentKey) at the last refresh. */
  lastTimetableKey?: string | null;
  /** CIV-3115: when the agency's timetable last changed (YYYYMMDD, timetableChangedDate). */
  timetableChangedAt?: string | null;
  /** CIV-7321: routes per agency id the config's agencyId leaves out or doesn't name, at the last refresh (leftOutAgencyIds.ts). */
  otherAgencyIdRoutes?: Record<string, number>;
  /** CIV-3926: a newer timetable replaced the one on show and has itself ended; its end (YYYYMMDD) caps lastFeedExpiry until
   *  a feed is processed again (stampReplacedTimetable). Absent otherwise. */
  replacedTimetableEnd?: string | null;
}

/**
 * CIV-1011 safeguard: when Atlas first obtained the feed file. A new file is obtained today; an unchanged
 * one keeps its recorded date, else the zip's own date (#1253), never the last refresh: Miami's April file
 * read as obtained on its 17 Sep refresh, after its bus services ended (Jul 19), so the safeguard took the
 * end as deliberate and showed no notice.
 */
export function feedFileDate(opts: { newFile: boolean; runDate: string; feedObtainedAt?: string | null; zipDate: string | null }): string | null {
  if (opts.newFile) return opts.runDate;
  return opts.feedObtainedAt ?? opts.zipDate ?? null;
}

/** Whether a feed's declared service end date is before the refresh date. */
export function isFeedExpired(feedExpiry: string | null | undefined, todayYmd: string): boolean {
  return isExpiredFeedExpiry(feedExpiry, todayYmd);
}

/** Replace known expired data only with a dated candidate that is current. */
export function shouldReplaceExpiredFeed(opts: {
  selectedExpiry: string | null | undefined;
  candidateExpiry: string | null | undefined;
  todayYmd: string;
}): boolean {
  return isFeedExpired(opts.selectedExpiry, opts.todayYmd)
    && !!opts.candidateExpiry
    && !isFeedExpired(opts.candidateExpiry, opts.todayYmd);
}

/**
 * Stop a scheduled refresh only when every feed part declares an expiry and all
 * of those dates are already past. An undated part is not enough evidence to
 * reject the update.
 */
export function shouldSkipAllExpiredFeeds(feedExpiries: Array<string | null | undefined>, todayYmd: string): boolean {
  const knownExpiries = feedExpiries.filter(isYmd);
  return knownExpiries.length === feedExpiries.length
    && knownExpiries.length > 0
    && knownExpiries.every(expiry => isFeedExpired(expiry, todayYmd));
}

/**
 * Whether a successful refresh should update lastFeed* on the agency record.
 * Zero-feature and validation-failed runs must leave metadata alone so
 * skip-if-unchanged does not permanently ignore a bad extract.
 */
export function shouldStampFeedMeta(featureCount: number): boolean {
  return featureCount > 0;
}

/**
 * Number of distinct routes drawn as lines in a route artifact. The processed featureCount also
 * counts stop points, so a feed whose trips have no shapes (El Monte, #634) passed the
 * zero-feature guards with stops only and was stamped "current" with 0 routes.
 */
export function routeLineCount(geojson: string): number {
  const features = (JSON.parse(geojson) as { features?: Array<{ geometry?: { type?: string } | null; properties?: Record<string, unknown> | null }> }).features ?? [];
  const routes = new Set<string>();
  for (const feature of features) {
    const type = feature.geometry?.type;
    if ((type === 'LineString' || type === 'MultiLineString') && feature.properties?.routeId != null) {
      routes.add(String(feature.properties.routeId));
    }
  }
  return routes.size;
}


export { PLACEHOLDER_EXPIRY_YEARS } from '../shared/rules/limits.js';
export { addYearsYmd } from '../shared/feedAvailability.js';

/**
 * The expiry to record for a refreshed feed. The processed expiry comes from
 * feed_info.txt only, while the peeked expiry also counts calendar.txt and
 * calendar_dates.txt. Agencies often leave feed_info stale while extending
 * their calendar, so the calendar end is used, but capped at feed_info end + 2
 * years and today + 2 years (today + 2 years alone without feed_info), so a
 * placeholder far-future end never stops an agency from showing as outdated.
 * The recorded value is the later of feed_info end and that capped end.
 * A placeholder calendar (ending more than 2 years after today) says nothing about when service ends,
 * so a feed_info end still to come wins outright (#875, CIV-3115's "feed_info end that wins"). One already
 * past does not: the calendars' trips still run, so the feed reads as no end date (the today + 2 years cap).
 * CIV-5982 (accuracy first: the service the calendars actually run): before, the past feed_info end won
 * too, so the rebuild refused Carson Circuit (calendar to 2032, feed_info 20261126) as ended while the
 * daily check, reading the calendar, called it current.
 * The calendar's own last real service date (calendarOnlyEnd: calendar.txt and added
 * calendar_dates, without feed_info) can only lower the result, never raise it, so a
 * feed_info end claiming 20350201 cannot keep a calendar that ended 20250531 current
 * (#1039, MAX). It is ignored when it is itself a placeholder (past today + 2 years).
 * Every expiry check reads this: refresh and reprocess record it in index.json,
 * the reprocess date check and the release gate compare it with today.
 */
export function recordedFeedExpiry(feedExpiry: string | null, peekedExpiry: string | null, todayYmd: string, calendarOnlyEnd?: string | null): string | null {
  const recorded = laterOfFeedInfoAndCappedCalendar(feedExpiry, peekedExpiry, todayYmd);
  const calendarCap = addYearsYmd(todayYmd.replace(/-/g, ''), PLACEHOLDER_EXPIRY_YEARS);
  if (isYmd(recorded) && isYmd(calendarOnlyEnd) && calendarOnlyEnd <= calendarCap && calendarOnlyEnd < recorded) return calendarOnlyEnd;
  return recorded;
}

function laterOfFeedInfoAndCappedCalendar(feedExpiry: string | null, peekedExpiry: string | null, todayYmd: string): string | null {
  const today = todayYmd.replace(/-/g, '');
  if (isYmd(peekedExpiry) && peekedExpiry > addYearsYmd(today, PLACEHOLDER_EXPIRY_YEARS)) {
    return isYmd(feedExpiry) && feedExpiry >= today ? feedExpiry : addYearsYmd(today, PLACEHOLDER_EXPIRY_YEARS);
  }
  const limits = [addYearsYmd(today, PLACEHOLDER_EXPIRY_YEARS)];
  if (isYmd(feedExpiry)) limits.push(addYearsYmd(feedExpiry, PLACEHOLDER_EXPIRY_YEARS));
  const capped = isYmd(peekedExpiry) ? [peekedExpiry, ...limits].sort()[0] : null;
  const valid = [feedExpiry, capped].filter(isYmd);
  if (valid.length) return valid.sort().at(-1)!;
  return feedExpiry ?? peekedExpiry ?? null;
}

/**
 * CIV-5982: the one end date read from a zip's own dates (peekFeedDates), for every expiry decision: the daily check, the
 * refresh's expired skip and the rebuild's date refusal all read this, so they never disagree on whether a feed has ended.
 */
export function feedServiceEnd(dates: { feedInfoEnd: string | null; feedExpiry: string | null; calendarOnlyEnd?: string | null }, todayYmd: string): string | null {
  return recordedFeedExpiry(dates.feedInfoEnd, dates.feedExpiry, todayYmd, dates.calendarOnlyEnd);
}

/**
 * The expiry a refresh records for the feed it just processed (stampFeedMeta), and the service end
 * its release gate checks, so the two never disagree (#1304). The gate read feed_info's 20350201
 * for MAX while 20250531 was recorded: the refresh wrote a changed file for an expired feed, and the
 * publish gate, reading the recorded end, refused the whole weekly release.
 */
export function refreshedFeedExpiry(opts: { feedExpiry: string | null; peekedExpiry: string | null; todayYmd: string; calendarExpiry?: string | null; calendarOnlyEnd?: string | null }): string | null {
  return recordedFeedExpiry(opts.feedExpiry, opts.calendarExpiry !== undefined ? opts.calendarExpiry : opts.peekedExpiry, opts.todayYmd, opts.calendarOnlyEnd);
}

/**
 * A refresh that skips an unchanged feed records nothing new, so an expiry stored before a rule
 * change stayed as it was: MAX kept feed_info's 20350201 after #1039 taught recordedFeedExpiry to
 * use the calendar's last service date (20250531), and no expired notice showed (CIV-443). The
 * skip path calls this to record the expiry today's rule gives the same feed, only ever lowering
 * it (a raise waits for a real refresh). Returns the old value when it changed, else null.
 */
export function lowerStoredFeedExpiry(
  agency: Pick<FeedMetaFields, 'lastFeedExpiry'>,
  opts: { feedInfoEnd: string | null; calendarEnd: string | null; calendarOnlyEnd: string | null; todayYmd: string },
): string | null {
  const recorded = recordedFeedExpiry(opts.feedInfoEnd, opts.calendarEnd, opts.todayYmd, opts.calendarOnlyEnd);
  const stored = agency.lastFeedExpiry ?? null;
  // The #1039 case: today's value is the calendar's own last service date. And #2072: a placeholder calendar
  // (past today + 2 years), where feed_info's end now wins outright (#875), though an older rule stored
  // feed_info end + 2 years (Simi Valley: 20250601 stored, feed_info 20230601). Both are fixed dates of
  // the feed. A lower value from the placeholder cap (today + 2 years) moves every week and says nothing new.
  const calendarIsPlaceholder = isYmd(opts.calendarEnd) && opts.calendarEnd > addYearsYmd(opts.todayYmd.replace(/-/g, ''), PLACEHOLDER_EXPIRY_YEARS);
  const fixedDate = recorded === opts.calendarOnlyEnd || (calendarIsPlaceholder && recorded === opts.feedInfoEnd);
  if (!isYmd(recorded) || !isYmd(stored) || recorded >= stored || !fixedDate) return null;
  agency.lastFeedExpiry = recorded;
  return stored;
}

/**
 * CIV-3115 (Ryan, 2026-11-27): the feed gives no real end date. Its calendar runs past today + PLACEHOLDER_EXPIRY_YEARS
 * (2099, 2050) and feed_info gives no end that wins, so the recorded expiry is only the placeholder cap. The cap stays in
 * lastFeedExpiry for the date checks; pages and answers say "no end date" instead of showing it.
 */
/**
 * CIV-5542 (#1687): a feed with no real end date is recorded as ending today + 2 years (the placeholder cap), so every
 * reprocess and refresh moved it forward a day (20281204 -> 20281212) and each metadata pull request carried 40-odd
 * agencies' worth of dates that said nothing new. A placeholder already stored stays while it is still over a year out;
 * a real end date, or a stored placeholder under a year out, is recorded as before.
 */
export function stablePlaceholderExpiry(stored: string | null | undefined, next: string | null, storedIsPlaceholder: boolean, nextIsPlaceholder: boolean, todayYmd: string): string | null {
  if (!storedIsPlaceholder || !nextIsPlaceholder || !isYmd(stored) || !isYmd(next)) return next;
  const floor = addYearsYmd(todayYmd.replace(/-/g, ''), PLACEHOLDER_EXPIRY_YEARS - 1);
  return stored >= floor && stored <= next ? stored : next;
}

export function isPlaceholderFeedEnd(feedExpiry: string | null, peekedExpiry: string | null, todayYmd: string, calendarOnlyEnd?: string | null, blanketYearEnd?: boolean): boolean {
  if (isRollingFeedEnd(feedExpiry, calendarOnlyEnd, blanketYearEnd)) return true;
  const cap = addYearsYmd(todayYmd.replace(/-/g, ''), PLACEHOLDER_EXPIRY_YEARS);
  return isYmd(peekedExpiry) && peekedExpiry > cap && recordedFeedExpiry(feedExpiry, peekedExpiry, todayYmd, calendarOnlyEnd) === cap;
}

/**
 * CIV-5548 (Ryan, 2026-12-14, picked 1: "Show no end date for these agencies, just that the schedule is republished
 * monthly"): feed_info's end is earlier than a blanket-year calendar's (calendarBlanketYearEnd), so neither is a real end:
 * the calendar's December 31 is a placeholder and feed_info's end rolls about a month ahead at each republish (NCSU
 * Wolfline: calendar 20271231, feed_info 20270112; 30 of 550 agencies, study run 49213116977). It reads as no end date.
 */
export function isRollingFeedEnd(feedInfoEnd: string | null | undefined, calendarOnlyEnd: string | null | undefined, blanketYearEnd: boolean | undefined): boolean {
  return !!blanketYearEnd && isYmd(feedInfoEnd) && isYmd(calendarOnlyEnd) && feedInfoEnd < calendarOnlyEnd;
}

/**
 * CIV-4715: the reason, link and date the agency exceptions check asks of every exception, written with the flag. Before,
 * the refresh set noFeedEnd alone and every refresh pull request adding one failed check:agency-exceptions until someone
 * wrote the note by hand. Only this note is removed with the flag; a note written by hand stays.
 */
export const NO_FEED_END_NOTE_REASON = 'Set by the weekly refresh: the feed gives no real end date (isPlaceholderFeedEnd, CIV-3115); the recorded end is a placeholder.';
type ExceptionNotes = Record<string, { reason?: string; issue?: string; date?: string } | undefined>;

/** Record or clear the CIV-3115 no-end-date flag, with its exception note (CIV-4715). Returns whether it changed. */
export function stampNoFeedEnd(agency: Pick<FeedMetaFields, 'noFeedEnd' | 'noFeedEndFor' | 'noFeedEndRolling' | 'lastFeedExpiry'> & { exceptionNotes?: ExceptionNotes }, placeholder: boolean, expiry: string | null | undefined = agency.lastFeedExpiry, todayIso: string = new Date().toISOString().slice(0, 10), rolling = false): boolean {
  if (isYmd(agency.noFeedEndFor) && agency.noFeedEndFor === expiry) placeholder = true;
  // CIV-5548: which kind of no end date, for the wording (a rolling feed_info end over a blanket-year calendar).
  const rollingNow = placeholder && rolling;
  const changed = (agency.noFeedEnd === true) !== placeholder || (agency.noFeedEndRolling === true) !== rollingNow;
  if (rollingNow) agency.noFeedEndRolling = true; else delete agency.noFeedEndRolling;
  const notes = agency.exceptionNotes;
  if (placeholder) {
    agency.noFeedEnd = true;
    // Also fills in the note for a flag set before CIV-4715 without one.
    if (!notes?.noFeedEnd) agency.exceptionNotes = { ...notes, noFeedEnd: { reason: NO_FEED_END_NOTE_REASON, issue: 'CIV-3115', date: todayIso } };
  } else {
    delete agency.noFeedEnd;
    if (notes?.noFeedEnd?.reason === NO_FEED_END_NOTE_REASON) {
      const { noFeedEnd: _gone, ...rest } = notes;
      if (Object.keys(rest).length) agency.exceptionNotes = rest; else delete agency.exceptionNotes;
    }
  }
  return changed;
}

/**
 * CIV-3115: the day the agency's timetable (its trips and stop times, timetableContentKey) last changed. A new key moves it
 * to the run date; the same key keeps it. The first reading, with no key recorded before, starts from the day Atlas first
 * obtained the current file (feedObtainedAt, else the zip's own date), so a file unchanged since 2022 reads 2022.
 */
export function timetableChangedDate(o: { key: string | null; lastKey?: string | null; previous?: string | null; obtainedAt?: string | null; runDate: string }): string | null {
  if (!o.key) return o.previous ?? null;
  if (o.lastKey && o.key !== o.lastKey) return o.runDate;
  return o.previous ?? o.obtainedAt ?? o.runDate;
}

/** Record the timetable key and the date it last changed. */
export function stampTimetableChange(agency: Pick<FeedMetaFields, 'lastTimetableKey' | 'timetableChangedAt' | 'feedObtainedAt'>, key: string | null, runDate: string, obtainedAt: string | null | undefined = agency.feedObtainedAt): void {
  const date = timetableChangedDate({ key, lastKey: agency.lastTimetableKey, previous: agency.timetableChangedAt, obtainedAt, runDate });
  if (key) agency.lastTimetableKey = key;
  if (date) agency.timetableChangedAt = date;
}

/** Apply feed metadata after a successful non-empty refresh. */
export function stampFeedMeta(
  agency: FeedMetaFields,
  opts: {
    feedExpiry: string | null;
    feedVersion: string | null;
    peekedExpiry: string | null;
    peekedVersion: string | null;
    todayYmd: string;
    /** The kept routes' latest service date (#1140); without it, the raw peeked expiry. */
    calendarExpiry?: string | null;
    /** Last real service date from the calendar alone (no feed_info); can only lower the expiry. */
    calendarOnlyEnd?: string | null;
    /** CIV-5548: the calendar runs to a blanket year end (calendarBlanketYearEnd). */
    blanketYearEnd?: boolean;
    /** The processed feed's listing end (ProcessResult.listingEnd); cleared when null. */
    listingEnd?: string | null;
    /** CIV-5221: the processed feed's earliest resume date (AgencyFeedResult.resumeDate); cleared when null. */
    resumeDate?: string | null;
    /** CIV-6069: AgencyFeedResult.temporaryService; cleared when null. */
    temporaryService?: { until: string } | null;
    /** CIV-7694: AgencyFeedResult.temporaryWeekend; cleared when null. */
    temporaryWeekend?: TemporaryWeekend | null;
    /** CIV-7339: AgencyFeedResult.blankStopTimes; cleared when false. */
    blankStopTimes?: boolean;
    /** The picked week's key (serviceWeekKey), for the next refresh's unchanged check. */
    serviceWeek?: string | null;
    /** When Atlas first obtained this file (YYYYMMDD), for the listing-end safeguard. */
    feedObtainedAt?: string | null;
    /** The feed's period start (feedPeriodStart), for the older-feed check (#1359). */
    feedStart?: string | null;
    /** CIV-6671: the feed's first calendar service date (lastServiceStart). */
    serviceStart?: string | null;
    /** The raw zip's archive key, whose hash the next refresh's unchanged check compares (#1423). */
    rawArchiveKey?: string | null;
    /** The zip's content key (zipContentKey), which the next refresh's unchanged check compares first. */
    contentKey?: string | null;
    /** CIV-5468: the processing-settings key (processConfigKey) the artifacts were built with. */
    configKey?: string | null;
    /** CIV-3115: the zip's timetableContentKey and the run date, for timetableChangedAt. */
    timetableKey?: string | null;
    runDate?: string;
  },
): void {
  // CIV-5542: a placeholder end already stored stays put (stablePlaceholderExpiry).
  const placeholder = isPlaceholderFeedEnd(opts.feedExpiry, opts.calendarExpiry !== undefined ? opts.calendarExpiry : opts.peekedExpiry, opts.todayYmd, opts.calendarOnlyEnd, opts.blanketYearEnd);
  const expiry = stablePlaceholderExpiry(agency.lastFeedExpiry, refreshedFeedExpiry(opts), agency.noFeedEnd === true, placeholder, opts.todayYmd);
  stampNoFeedEnd(agency, placeholder, expiry, undefined, isRollingFeedEnd(opts.feedExpiry, opts.calendarOnlyEnd, opts.blanketYearEnd));
  // CIV-3926: a processed feed is the timetable on show now.
  delete agency.replacedTimetableEnd;
  delete agency.endedFileSeen;
  delete agency.copyBuiltAt;
  if (opts.rawArchiveKey !== undefined) agency.lastRawArchiveKey = opts.rawArchiveKey;
  if (opts.contentKey) agency.lastFeedContentKey = opts.contentKey;
  else if (opts.contentKey === null) delete agency.lastFeedContentKey;
  if (opts.configKey) agency.lastProcessConfigKey = opts.configKey;
  agency.lastFeedExpiry = expiry;
  agency.lastPeekedExpiry = opts.peekedExpiry;
  if (opts.feedStart !== undefined) agency.lastFeedStart = opts.feedStart;
  if (opts.serviceStart) agency.lastServiceStart = opts.serviceStart;
  else if (opts.serviceStart === null) delete agency.lastServiceStart;
  agency.lastFeedVersion = opts.feedVersion ?? opts.peekedVersion ?? null;
  agency.lastRefreshedAt = opts.todayYmd;
  agency.feedRefreshStatus = 'current';
  agency.feedRefreshError = null;
  agency.feedRefreshErrorAt = null;
  agency.feedRefreshRetryCount = 0;
  delete agency.heldFeedStart;
  delete agency.refusedFeedSha256;
  delete agency.refusedSince;
  delete agency.refusedConfigKey;
  stampListingEnd(agency, opts.listingEnd);
  if (opts.resumeDate) agency.nextResumeDate = opts.resumeDate;
  else if (opts.resumeDate === null) delete agency.nextResumeDate;
  if (opts.temporaryService !== undefined) {
    delete agency.temporaryService;
    delete agency.temporaryUntil;
    if (opts.temporaryService) Object.assign(agency, { temporaryService: true, temporaryUntil: opts.temporaryService.until });
  }
  if (opts.temporaryWeekend) agency.temporaryWeekend = opts.temporaryWeekend;
  else if (opts.temporaryWeekend === null) delete agency.temporaryWeekend;
  if (opts.blankStopTimes) agency.blankStopTimes = true;
  else if (opts.blankStopTimes === false) delete agency.blankStopTimes;
  if (opts.serviceWeek) agency.lastServiceWeek = opts.serviceWeek;
  else if (opts.serviceWeek === null) delete agency.lastServiceWeek;
  if (opts.feedObtainedAt) agency.feedObtainedAt = opts.feedObtainedAt;
  if (opts.timetableKey !== undefined && opts.runDate) stampTimetableChange(agency, opts.timetableKey, opts.runDate);
}

/** Record or clear the CIV-1011 listing end. Returns whether it changed. */
export function stampListingEnd(agency: Pick<FeedMetaFields, 'listingEndedOn'>, listingEnd: string | null | undefined): boolean {
  const next = listingEnd && /^\d{8}$/.test(listingEnd) ? listingEnd : null;
  if ((agency.listingEndedOn ?? null) === next) return false;
  if (next) agency.listingEndedOn = next;
  else delete agency.listingEndedOn;
  return true;
}

/**
 * After reprocess-derived-artifacts publishes an agency, record the expiry of the feed it was
 * built from, with the same placeholder cap as a refresh. Without this, index.json kept the
 * expiry of an older feed: publish-data-release then blocked mcts and sfmta as "service ended"
 * and the site showed false expired notices (#837). Only the expiry fields change; the refresh
 * bookkeeping (version, archive key, refresh date) stays with refresh. Returns whether anything
 * changed, so unchanged agencies leave their files alone.
 */
export function stampReprocessedFeedExpiry(
  agency: Pick<FeedMetaFields, 'lastFeedExpiry' | 'lastPeekedExpiry' | 'lastFeedStart' | 'listingEndedOn' | 'noFeedEnd' | 'noFeedEndFor' | 'noFeedEndRolling' | 'lastTimetableKey' | 'timetableChangedAt' | 'feedObtainedAt' | 'replacedTimetableEnd'>,
  opts: {
    feedExpiry: string | null; calendarExpiry: string | null; todayYmd: string; calendarOnlyEnd?: string | null; blanketYearEnd?: boolean; listingEnd?: string | null; feedStart?: string | null;
    /** CIV-3115: the processed zip's timetableContentKey and the run date, for timetableChangedAt. */
    timetableKey?: string | null; runDate?: string;
  },
): boolean {
  const placeholder = isPlaceholderFeedEnd(opts.feedExpiry, opts.calendarExpiry, opts.todayYmd, opts.calendarOnlyEnd, opts.blanketYearEnd);
  const ownExpiry = stablePlaceholderExpiry(agency.lastFeedExpiry, recordedFeedExpiry(opts.feedExpiry, opts.calendarExpiry, opts.todayYmd, opts.calendarOnlyEnd), agency.noFeedEnd === true, placeholder, opts.todayYmd);
  if (ownExpiry == null) return false;
  // CIV-3926: a timetable a newer, ended one replaced keeps that one's end.
  const replacedEnd = isYmd(agency.replacedTimetableEnd) && isYmd(ownExpiry) && agency.replacedTimetableEnd < ownExpiry ? agency.replacedTimetableEnd : null;
  const lastFeedExpiry = replacedEnd ?? ownExpiry;
  let listingChanged = opts.listingEnd !== undefined && stampListingEnd(agency, opts.listingEnd);
  // CIV-3115: the no-end-date flag and the timetable's last change travel with the expiry.
  if (stampNoFeedEnd(agency, !replacedEnd && placeholder, lastFeedExpiry, undefined, isRollingFeedEnd(opts.feedExpiry, opts.calendarOnlyEnd, opts.blanketYearEnd))) listingChanged = true;
  if (opts.timetableKey !== undefined && opts.runDate) {
    const before = `${agency.lastTimetableKey ?? ''}|${agency.timetableChangedAt ?? ''}`;
    stampTimetableChange(agency, opts.timetableKey, opts.runDate);
    if (`${agency.lastTimetableKey ?? ''}|${agency.timetableChangedAt ?? ''}` !== before) listingChanged = true;
  }
  const lastPeekedExpiry = opts.calendarExpiry ?? agency.lastPeekedExpiry ?? null;
  // The period start travels with the expiry (#1359); a record without one gains it.
  const lastFeedStart = opts.feedStart !== undefined ? opts.feedStart : (agency.lastFeedStart ?? null);
  const startChanged = (agency.lastFeedStart ?? null) !== lastFeedStart;
  if (agency.lastFeedExpiry === lastFeedExpiry && (agency.lastPeekedExpiry ?? null) === lastPeekedExpiry && !startChanged) return listingChanged;
  agency.lastFeedExpiry = lastFeedExpiry;
  agency.lastPeekedExpiry = lastPeekedExpiry;
  if (lastFeedStart) agency.lastFeedStart = lastFeedStart;
  else delete agency.lastFeedStart;
  return true;
}

/**
 * Record each supplemental feed's expiry, version and raw archive key next to
 * the main feed's lastFeed* fields, in supplementalFeedUrls order. Freshness
 * checks read these through earliestFeedExpiry so an expired supplemental
 * (e.g. a separate rail feed) marks the agency outdated (#630).
 */
export function stampSupplementalFeedMeta(agency: FeedMetaFields, feeds: SupplementalFeedMeta[]): void {
  if (feeds.length === 0) {
    delete agency.lastSupplementalFeeds;
    return;
  }
  agency.lastSupplementalFeeds = feeds.map(({ feedExpiry, feedVersion, rawArchiveKey }) => ({ feedExpiry, feedVersion, rawArchiveKey }));
}

/**
 * CIV-5462 (Strategy's CIV-5454 review: MBTA on 12-13 still said "current" with its kept schedule ended 12-12): a refresh's
 * honest state. "held" = the release gate refused the agency's newer feed, so the last good timetable stays on show;
 * "held, expired" = held, and that kept timetable has already ended.
 */
export type FeedRefreshStatus = 'current' | 'stale' | 'held' | 'held, expired';

/** CIV-5462: "held" or "held, expired" for an agency whose newer feed the gate refused (refusedFeedSha256), else null. */
export function heldRefreshStatus(agency: Pick<FeedMetaFields, 'refusedFeedSha256' | 'lastFeedExpiry'>, todayYmd: string): 'held' | 'held, expired' | null {
  if (!agency.refusedFeedSha256) return null;
  return agency.lastFeedExpiry && agency.lastFeedExpiry < todayYmd ? 'held, expired' : 'held';
}

/** CIV-5462: stamp a refused agency's status from its hold and its kept timetable's end. */
export function markFeedHeld(agency: FeedMetaFields, todayYmd: string): void {
  const held = heldRefreshStatus(agency, todayYmd);
  if (!held) return;
  agency.feedRefreshStatus = held;
  // CIV-5460: the hold's age counts from the first refusal, not the latest one.
  agency.refusedSince ??= todayYmd;
}

/** CIV-8073: whether a check read a file of the agency's that couldn't be used, so Atlas has seen a newer one than the map's. */
export const readUnusableFile = (agency: { feedCheckProblem?: string }): boolean => agency.feedCheckProblem === 'invalid' || agency.feedCheckProblem === 'no-routes';
/** A download that fails after such a check doesn't unsay it: only reading the file again does. */
const problemNow = (agency: { feedCheckProblem?: FeedCheckProblem }, problem: FeedCheckProblem): FeedCheckProblem =>
  problem === 'download' && readUnusableFile(agency) ? agency.feedCheckProblem! : problem;

/**
 * CIV-7983: at each check, whether the agency's own file was read. A backup source or a copy Atlas kept isn't the agency's
 * file, so a check that fell back to one because the download failed is a failed check too.
 */
export function stampFeedRead(agency: Pick<FeedMetaFields, 'feedCheckProblem'>, opts: { ownFileRead: boolean }): void {
  if (opts.ownFileRead) delete agency.feedCheckProblem;
  else agency.feedCheckProblem = problemNow(agency, 'download');
}

/**
 * CIV-7983 (Xpress GA): the file just read has ended. Records its end when it is a newer file than the one on show, not the
 * same file: other contents, and a later end or a later start. stampReplacedTimetable takes only one that ends before the
 * timetable on show, whose expiry it lowers.
 */
export function stampEndedFileSeen(
  agency: Pick<FeedMetaFields, 'lastFeedExpiry' | 'lastPeekedExpiry' | 'lastFeedStart' | 'feedObtainedAt' | 'lastRefreshedAt' | 'endedFileSeen'>,
  opts: { end: string | null; start: string | null; sameFile: boolean },
): void {
  const { end } = opts;
  const shown = [agency.lastFeedExpiry, agency.lastPeekedExpiry].filter(isYmd).sort().at(-1);
  const newer = isYmd(end) && !opts.sameFile && ((!!shown && end > shown) || candidateStartsLater({
    candidateStart: opts.start, existingStart: agency.lastFeedStart, existingObtainedAt: agency.feedObtainedAt, recordedAt: agency.lastRefreshedAt,
  }));
  if (newer) agency.endedFileSeen = end;
  else delete agency.endedFileSeen;
}

/** Preserve the last good artifact while recording that a refresh needs another attempt. */
export function markFeedStale(
  agency: FeedMetaFields,
  opts: { reason: string; todayYmd: string; /** Set where the check couldn't use the agency's file; left out where it read one that has ended. */ problem?: FeedCheckProblem },
): void {
  if (opts.problem) agency.feedCheckProblem = problemNow(agency, opts.problem);
  agency.lastFeedCheckAt = opts.todayYmd;
  agency.feedRefreshStatus = 'stale';
  agency.feedRefreshError = opts.reason;
  agency.feedRefreshErrorAt = opts.todayYmd;
  agency.feedRefreshRetryCount = (agency.feedRefreshRetryCount ?? 0) + 1;
}

/**
 * Never replace a dated active snapshot with an older or undated candidate. A stamp recorded from a
 * placeholder end sets no floor (CIV-1351): when the active feed's own uncapped end (lastPeekedExpiry,
 * else the recorded expiry) is more than PLACEHOLDER_EXPIRY_YEARS past the date it was recorded, it
 * says nothing about when that service ends, and every real-dated feed would read as older (st-george,
 * 2026-11-06: the city feed 20271231 refused against the old timetable's 20310130; CIV-1334 cleared the
 * same stamp by hand). The record date, not today, keeps that verdict from drifting as today's horizon
 * moves past a stamp.
 */
export function candidateIsOlderThanActive(opts: {
  candidateExpiry: string | null;
  /** The candidate's period start (feedPeriodStart). */
  candidateStart?: string | null;
  existingExpiry?: string | null;
  /** The live feed's period start (lastFeedStart), when the record carries it. */
  existingStart?: string | null;
  /** When Atlas obtained the live feed file (feedObtainedAt); the record date stands in when absent. */
  existingObtainedAt?: string | null;
  /** The active feed's uncapped end (lastPeekedExpiry); the recorded expiry stands in when absent. */
  existingPeekedExpiry?: string | null;
  /** When the stamp was recorded (lastRefreshedAt, YYYY-MM-DD or YYYYMMDD); today stands in when absent. */
  recordedAt?: string | null;
  todayYmd?: string;
}): boolean {
  if (!opts.existingExpiry) return false;
  const recordedAt = opts.recordedAt ?? opts.todayYmd;
  if (recordedAt) {
    const ownEnd = opts.existingPeekedExpiry ?? opts.existingExpiry;
    if (isYmd(ownEnd) && ownEnd > addYearsYmd(recordedAt, PLACEHOLDER_EXPIRY_YEARS)) return false;
  }
  if (!opts.candidateExpiry) return true;
  if (candidateStartsLater({ ...opts, recordedAt })) return false;
  return opts.candidateExpiry < opts.existingExpiry;
}

/**
 * #1359: a new timetable period usually ends sooner than the long calendar it replaces (tulsa's
 * September feed to 20261205 against the April feed to 20261231), so a later period start is a newer
 * feed whatever its end. Without a stored start, a period that began after Atlas obtained the live
 * feed is newer too. A candidate starting the same day or earlier (qline's earlier edition, a transient
 * older download) is not.
 */
export function candidateStartsLater(opts: {
  candidateStart?: string | null; existingStart?: string | null; existingObtainedAt?: string | null; recordedAt?: string | null;
}): boolean {
  if (!isYmd(opts.candidateStart)) return false;
  const liveStart = opts.existingStart ?? null;
  if (isYmd(liveStart)) return opts.candidateStart > liveStart;
  const obtained = (opts.existingObtainedAt ?? opts.recordedAt ?? '').replace(/-/g, '');
  return isYmd(obtained) && opts.candidateStart > obtained;
}

/**
 * CIV-3926 (#2143): every feed the refresh found has ended, and the newest of them started after the timetable on show, so it
 * replaced that timetable. The timetable on show is then over too, whatever end it claims: its expiry becomes the newer feed's
 * end, so it reads as ended (Sonoma County Transit showed its May timetable "valid through 2031-06-08", though the July
 * timetable that replaced it ended 2026-10-31). Only ever lowers the expiry. Returns whether anything changed.
 */
export function stampReplacedTimetable(
  agency: Pick<FeedMetaFields, 'lastFeedExpiry' | 'lastFeedStart' | 'feedObtainedAt' | 'lastRefreshedAt' | 'noFeedEnd' | 'noFeedEndFor' | 'replacedTimetableEnd'>,
  opts: { candidateExpiry: string | null; candidateStart: string | null },
): boolean {
  const end = opts.candidateExpiry;
  if (!isYmd(end) || !isYmd(agency.lastFeedExpiry) || end >= agency.lastFeedExpiry) return false;
  if (!candidateStartsLater({
    candidateStart: opts.candidateStart, existingStart: agency.lastFeedStart, existingObtainedAt: agency.feedObtainedAt, recordedAt: agency.lastRefreshedAt,
  })) return false;
  agency.replacedTimetableEnd = end;
  agency.lastFeedExpiry = end;
  stampNoFeedEnd(agency, false);
  return true;
}

/** A feed's period start: feed_info's start date, else the earliest calendar start (#1359). */
export function feedPeriodStart(dates: { feedInfoStart?: string | null; feedStart: string | null }): string | null {
  return dates.feedInfoStart ?? dates.feedStart ?? null;
}

/** The content hash at the end of a raw archive key (`<label>-<16 hex>`); null for older keys without one. */
export function rawArchiveKeyDigest(key: string | null | undefined): string | null {
  const match = key ? /-([0-9a-f]{16})$/.exec(key) : null;
  return match ? match[1] : null;
}

/**
 * #1423/#1429: whether the downloaded zip differs from the one the live artifacts were built from, read
 * from its contents. The content keys (zipContentKey) decide when both are known, so a re-zip of the same
 * files is unchanged; else the recorded zip's hash (lastRawArchiveKey) against this zip's. Null when
 * neither is recorded: each caller then keeps its own feed_version / end-date rule.
 */
export function feedContentsChanged(opts: {
  contentKey?: string | null;
  lastFeedContentKey?: string | null;
  zipDigest?: string | null;
  /** Archive key of the zip the live artifacts came from; its hash decides "unchanged" (#1423). */
  lastRawArchiveKey?: string | null;
}): { changed: boolean; by: 'contents' | 'zip'; key: string } | null {
  if (opts.contentKey && opts.lastFeedContentKey) {
    return { changed: opts.contentKey !== opts.lastFeedContentKey, by: 'contents', key: opts.contentKey };
  }
  const lastDigest = rawArchiveKeyDigest(opts.lastRawArchiveKey);
  if (opts.zipDigest && lastDigest) return { changed: opts.zipDigest !== lastDigest, by: 'zip', key: lastDigest };
  return null;
}

/**
 * Whether Atlas obtained a new feed file this run (feedFileDate's newFile). The contents decide when
 * recorded (feedContentsChanged); without them, a changed feed_version or end date (#1429).
 */
export function isNewFeedFile(
  agency: Pick<FeedMetaFields, 'lastFeedVersion' | 'lastPeekedExpiry' | 'lastFeedExpiry'>,
  peekedExpiry: string | null,
  peekedVersion: string | null,
  contentsChanged: boolean | null,
): boolean {
  if (contentsChanged !== null) return contentsChanged;
  return (peekedVersion ?? null) !== (agency.lastFeedVersion ?? null)
    || (peekedExpiry ?? null) !== (agency.lastPeekedExpiry ?? agency.lastFeedExpiry ?? null);
}

export type RefreshSkipReason =
  | { skip: true; reason: string }
  | { skip: false };

/**
 * Skip only when the feed identity is unchanged. An expiry-date match alone is
 * insufficient because agencies can publish a new feed_version mid-period.
 */
export function decideRefreshSkipUnchanged(opts: {
  forceRefresh: boolean;
  hasSupplementals: boolean;
  feedExpired: boolean;
  peekedExpiry: string | null;
  peekedVersion: string | null;
  lastFeedExpiry?: string | null;
  /** Uncapped expiry stored at the last refresh; the right key to compare a raw peek against (#688). */
  lastPeekedExpiry?: string | null;
  lastFeedVersion?: string | null;
  /**
   * The agency reads its feed as of the run date on the old picker (#774), so an unchanged feed
   * still has new output. CIV-1101: only without a service-week key (the kill switch); with one,
   * a moved week reprocesses like any other agency.
   */
  referenceDateFromRunDate?: boolean;
  /** CIV-1011 stage 4: the picked week's key now (serviceWeekKey) and at the last refresh; a moved week reprocesses. */
  serviceWeek?: string | null;
  lastServiceWeek?: string | null;
  /** CIV-6050: History was not saved at the last processing (a holiday or break week) and this week is an ordinary one, so it is now. */
  historyDue?: boolean;
  /** #1423: the downloaded zip's content hash (rawFeedDigest). */
  zipDigest?: string | null;
  /** #1423: the archive key of the zip the live artifacts were built from; its hash suffix is compared with zipDigest. */
  /** Archive key of the zip the live artifacts came from; its hash decides "unchanged" (#1423). */
  lastRawArchiveKey?: string | null;
  /** Without a recorded key: the stem of the newest zip in the agency's archive (newestArchivedZipStem). */
  archivedRawKey?: string | null;
  /** The downloaded zip's content key (zipContentKey) and the one recorded at the last processing. */
  contentKey?: string | null;
  lastFeedContentKey?: string | null;
  /** CIV-5468: the agency's processing-settings key now (processConfigKey) and at its last processing. */
  configKey?: string | null;
  lastConfigKey?: string | null;
}): RefreshSkipReason {
  if (opts.configKey && opts.lastConfigKey && opts.configKey !== opts.lastConfigKey) return { skip: false };
  if (opts.forceRefresh || opts.hasSupplementals || opts.feedExpired || (opts.referenceDateFromRunDate && !opts.serviceWeek)) return { skip: false };
  if (opts.historyDue) return { skip: false };
  if (opts.serviceWeek && opts.serviceWeek !== (opts.lastServiceWeek ?? null)) return { skip: false };
  // The files inside the zip decide when both content keys are known, so a publisher that re-zips the
  // same files every download is not reprocessed weekly. Else, when the last ingested zip's hash is
  // recorded, it alone decides (#1423): Dutchess republished a corrected feed with the same end date and
  // version, and the date rule below skipped it.
  const contents = feedContentsChanged(opts);
  if (contents) {
    if (contents.changed) return { skip: false };
    return { skip: true, reason: contents.by === 'contents' ? `skipped (same feed contents: ${contents.key})` : `skipped (same zip: ${contents.key})` };
  }
  // A record without a key compares against the newest archived zip, which can only veto a skip: the
  // archive also holds zips refresh never processed (a held future timetable, backfills), so a match
  // there falls through to the rule below rather than skipping a held feed on its start date (#1144).
  const archivedDigest = rawArchiveKeyDigest(opts.archivedRawKey);
  if (opts.zipDigest && archivedDigest && opts.zipDigest !== archivedDigest) return { skip: false };
  // No recorded hash and no differing archived zip: the end-date / version rule.
  const { peekedExpiry, peekedVersion, lastFeedVersion } = opts;
  // Older records have no uncapped value; compare against the recorded one as before.
  const lastFeedExpiry = opts.lastPeekedExpiry ?? opts.lastFeedExpiry;
  const versionKnown = !!peekedVersion && !!lastFeedVersion;
  if (versionKnown && peekedVersion !== lastFeedVersion) return { skip: false };
  if (peekedExpiry && lastFeedExpiry && peekedExpiry === lastFeedExpiry) {
    return { skip: true, reason: `skipped (same schedule period: ${peekedExpiry})` };
  }
  if (!peekedExpiry && versionKnown && peekedVersion === lastFeedVersion) {
    return { skip: true, reason: `skipped (same feed version: ${peekedVersion})` };
  }
  return { skip: false };
}

/**
 * A staged agency stays staged until a refresh actually published its data.
 * Stale, unchanged and refused results published nothing, so un-staging then
 * would expose an agency with nothing to render.
 */
export function shouldClearStaged(result: { processed?: boolean }): boolean {
  return result.processed === true;
}
