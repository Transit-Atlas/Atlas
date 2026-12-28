/** Release diff gate: per-agency evaluation and the whole-run evaluator (CIV-4129, split out of releaseDiff.ts). */
import { dropGuardRefusal, routeIdDropNote } from './dropGuard.js';
import { addYearsYmd, PLACEHOLDER_EXPIRY_YEARS } from './refreshMeta.js';
import { configCenter, feedNameMismatch, homeCheck, wrongPlace } from './agencyIdentity.js';
import { type GateFlagName, type GateLevel, type GateFlag, type HoldSort, HEADWAY_SHIFT_RED_SHARE, HEADWAY_SHIFT_YELLOW_SHARE, HEADWAY_SHIFT_MIN_ROUTES, HEADWAY_SHIFT_MIN_SHIFTED, ROUTE_SHIFT_TIER_STEPS, SPAN_SHIFT_MINUTES, ROUTE_SHIFT_MAX_LISTED, HEADWAY_LOST_RED_SHARE, HEADWAY_LOST_RED_MIN, DAY_SHRUNK_RATIO, DUPLICATE_SIMILARITY, DUPLICATE_MIN_ROUTES } from './releaseDiffRules.js';
import { type ArtifactSummary, type ServiceWindow } from './releaseDiffSummary.js';
import { routeSimilarity, headwayShift, routeShifts, dayChanges, dayCounts, seasonalPause, type LostLine, lostLines, spanShifts } from './releaseDiffChecks.js';
import { weekEvidence } from './releaseDiffWeek.js';
import { stackedHold } from './releaseDiffStacked.js';
import { agencyShowsPublicly, type ShowsEntry } from '../shared/agencyShows.js';
import { endedScheduleHidden } from '../shared/feedAvailability.js';

export interface AgencyGateInput {
  slug: string;
  /** Live summary, or null when no live artifact could be read. */
  live: ArtifactSummary | null;
  next: ArtifactSummary;
  service?: ServiceWindow;
  /** Reprocess refuses agencies with no readable live artifact; refresh and publish allow them. */
  allowMissingLive: boolean;
  /** CIV-7203: the live release lists this agency, so it has a live file whether or not it can be read. */
  inLiveRelease?: boolean;
  home?: AgencyHome;
}

/** What the agency's config says it is, for the wrong-place and name-mismatch checks (CIV-3282). */
export interface AgencyHome {
  /** The config's [lat, lon] center. */
  center?: unknown;
  /** The config's names (agencyIdentity.configNames). */
  names?: string[];
  /** agency_name values from the feed's agency.txt, when the caller has the feed (refresh). */
  feedAgencyNames?: string[];
}

export interface GatePeer {
  slug: string;
  summary: ArtifactSummary;
  /** Hidden or staged: a match is reported yellow, since the copy does not reach users. */
  hidden?: boolean;
}

const flag = (slug: string, name: GateFlagName, level: GateLevel, message: string): GateFlag => ({ slug, flag: name, level, message });

/** CIV-6064: every lost line is named: the first ROUTE_SHIFT_MAX_LISTED with the reason, the rest by name. */
const everyLine = (lines: readonly LostLine[]): string => {
  const rest = lines.slice(ROUTE_SHIFT_MAX_LISTED).map(g => g.line);
  return `${lines.slice(0, ROUTE_SHIFT_MAX_LISTED).map(g => g.text).join('; ')}${rest.length ? `; and ${rest.join(', ')}` : ''}`;
};

export function evaluateAgency(input: AgencyGateInput, peers: GatePeer[], todayYmd: string): GateFlag[] {
  const { slug, next } = input;
  const flags: GateFlag[] = [];

  // New to the release (no live artifact where missing live is allowed), or a
  // live artifact from before route schema v2: report it as added and skip
  // the before/after diff, which would compare against nothing or stale data.
  const legacyLive = !!input.live && input.live.schemaVersion == null && next.schemaVersion != null;
  // CIV-7203: a live file that should be there and can't be read is no new agency: hold, with nothing to compare.
  if (!input.live && input.inLiveRelease) {
    flags.push(flag(slug, 'live-missing', 'red', 'the live release lists this agency but its live file can\'t be read, so nothing can be compared'));
  } else if ((!input.live && input.allowMissingLive) || legacyLive) {
    flags.push(flag(slug, 'added', 'yellow', legacyLive
      ? 'live artifact predates route schema v2; treated as new, no before/after diff'
      : 'no live artifact to compare with (new to this release); no before/after diff'));
  }
  const live = legacyLive ? null : input.live;

  // The drop guard shared with refresh and reprocess since #628/#657.
  const drop = dropGuardRefusal(live?.counts ?? null, next.counts, { allowDrop: false, allowMissingLive: input.allowMissingLive || legacyLive });
  // CIV-1076: every route live has that the new output lacks runs again later in the same current feed
  // (Telluride's Goose between seasons). The drop is reviewed, not blocked; an expired feed stays red below.
  const pause = live ? seasonalPause(live, next, input.service?.end ?? null, todayYmd) : null;
  // CIV-6050: what the new file says of its own ordinary weeks. A loss it explains (a holiday, a break) is listed, not held.
  const week = live ? weekEvidence(live, next) : null;
  const weekNote = 'the week read is a holiday or a break; the file\'s ordinary weeks keep the service';
  const lost = live ? lostLines(live, next, input.service) : [];
  const gone = lost.filter(g => !g.pass);
  const passed = lost.filter(g => g.pass);
  const onlyPaused = !!week && gone.length === 0 && passed.some(g => g.pass === 'later' || g.pass === 'same-file');
  const explainedDrop = !pause && gone.length === 0 && !!week?.dropExplained;
  if (drop && explainedDrop) flags.push(flag(slug, 'drop', 'yellow', `${drop}; ${week!.endsFirst ? 'the live map\'s own file, read for a holiday or a break, and it ends before its next ordinary week' : weekNote}`));
  else if (drop) flags.push(pause ? flag(slug, 'drop', 'yellow', `${drop}; ${pause}`) : flag(slug, 'drop', 'red', drop));
  // CIV-6050: a holiday map is small already, so a cut in the ordinary service behind it is no drop from live.
  if (week?.ordinaryDrop.length) {
    flags.push(flag(slug, 'ordinary-drop', 'red', `the file's ordinary weeks have far fewer departures than live had in one (${week.ordinaryDrop.join(', ')}); the live map shows a holiday or a break`));
  }
  const stackedFlag = stackedHold(live, next, input.home?.names);
  if (stackedFlag) flags.push(flag(slug, 'stacked-timetables', stackedFlag.level, stackedFlag.message));
  // CIV-3961: route ids are not a drop measure; a sharp fall in them with lines, stops and departures holding is a note.
  const idNote = live && !drop ? routeIdDropNote(live.counts, next.counts) : null;
  if (idNote) flags.push(flag(slug, 'drop', 'yellow', idNote));

  // CIV-3974: every lost line that doesn't run again later is listed, below the drop's 20% too (red vs yellow for one
  // lost line is a later decision; yellow lists it for review).
  // CIV-3979: a lost line is red: held for the publisher when its calendar contradicts its own name, else for Ryan.
  // CIV-4307: a renamed line (40 to 40x) and a line whose live feed ended before this one starts pass, listed in yellow.
  // CIV-6064 (Atlas-Internal#1874): a line that runs again later is listed too, in a pause as well, so no line ever leaves the
  // map unmentioned (MiWay 126 and 135 over a holiday week).
  if (gone.length) {
    flags.push(flag(slug, 'line-lost', 'red',
      `${gone.length} line${gone.length === 1 ? '' : 's'} ${gone.some(g => g.later) ? `in the live release ${gone.length === 1 ? 'is' : 'are'} missing from the new output` : `live has ${gone.length === 1 ? 'is' : 'are'} gone, with no later service in this feed`} (${everyLine(gone)})`));
  }
  if (passed.length) {
    flags.push(flag(slug, 'line-lost', 'yellow',
      `${passed.length} line${passed.length === 1 ? '' : 's'} live has ${passed.length === 1 ? 'is' : 'are'} missing from the new output but pass${passed.length === 1 ? 'es' : ''} (${everyLine(passed)})`));
  }

  if (live && live.counts.routes > 0 && next.counts.routes === 0) {
    const message = `live has ${live.counts.routes} routes, the new output has none`;
    flags.push(pause || onlyPaused ? flag(slug, 'empty', 'yellow', `${message}; ${pause ?? weekNote}`) : flag(slug, 'empty', 'red', message));
  }

  if (live) {
    const lost = live.modes.filter(mode => !next.modes.includes(mode));
    if (lost.length && next.counts.routes > 0) {
      const message = `loses ${lost.join(', ')} (live ${live.modes.join(', ')}; new ${next.modes.join(', ') || 'none'})`;
      flags.push(pause || onlyPaused ? flag(slug, 'mode-lost', 'yellow', `${message}; ${pause ?? weekNote}`) : flag(slug, 'mode-lost', 'red', message));
    }

    const shift = headwayShift(live, next);
    let agencyShift = false;
    if (shift.compared >= HEADWAY_SHIFT_MIN_ROUTES && shift.shifted.length >= HEADWAY_SHIFT_MIN_SHIFTED) {
      const share = shift.shifted.length / shift.compared;
      // CIV-6050: lines whose ordinary service is about the same on both sides moved with the week, not the timetable.
      const byWeek = week ? shift.shifted.filter(week.movedByWeek).length : 0;
      const heldShare = (shift.shifted.length - byWeek) / shift.compared;
      const level: GateLevel | null = heldShare >= HEADWAY_SHIFT_RED_SHARE ? 'red' : share >= HEADWAY_SHIFT_YELLOW_SHARE ? 'yellow' : null;
      if (level) {
        agencyShift = true;
        const examples = shift.shifted.slice(0, 6).map(id => `${id} ${shift.examples[id]}`).join(', ');
        flags.push(flag(slug, 'headway-shift', level,
          `${shift.shifted.length} of ${shift.compared} lines' filter headway halves or doubles in some day and period (${Math.round(share * 100)}%; ${examples}${shift.shifted.length > 6 ? ', ...' : ''})${byWeek ? `; ${byWeek} of them only because the week is a holiday or a break` : ''}`));
      }
    }

    // Per-route check, whatever the agency's size: one badly wrong route at a
    // small agency never reaches the share thresholds above (#707). Yellow, so
    // it is listed for review without blocking; skipped when headway-shift
    // already reports the agency.
    const { shifted, lost: lostDirections, gained, liveDirections } = routeShifts(live, next);
    const routes = agencyShift ? [] : shifted;
    if (routes.length) {
      flags.push(flag(slug, 'route-shift', 'yellow',
        `${routes.length} line${routes.length === 1 ? '' : 's'} with a weekday tier change of ${ROUTE_SHIFT_TIER_STEPS}+ steps or a halved/doubled headway (${routes.slice(0, ROUTE_SHIFT_MAX_LISTED).join('; ')}${routes.length > ROUTE_SHIFT_MAX_LISTED ? '; ...' : ''})`));
    }

    // CIV-3657: a route's weekday first or last trip moving by an hour or more. Report only (yellow), every agency.
    const spanMoved = spanShifts(live, next);
    if (spanMoved.length) {
      flags.push(flag(slug, 'span-shift', 'yellow',
        `${spanMoved.length} weekday route/direction${spanMoved.length === 1 ? '' : 's'} whose first or last trip moved ${SPAN_SHIFT_MINUTES}+ min (${spanMoved.slice(0, ROUTE_SHIFT_MAX_LISTED).join('; ')}${spanMoved.length > ROUTE_SHIFT_MAX_LISTED ? '; ...' : ''})`));
    }

    // Routes live ran only on weekends that now run on weekdays are never in
    // the comparison above, which starts from live's weekday rows (#714).
    if (gained.length) {
      flags.push(flag(slug, 'route-shift', 'yellow',
        `${gained.length} route${gained.length === 1 ? '' : 's'} with no weekday service live now run${gained.length === 1 ? 's' : ''} on weekdays (${gained.slice(0, ROUTE_SHIFT_MAX_LISTED).join('; ')}${gained.length > ROUTE_SHIFT_MAX_LISTED ? '; ...' : ''})`));
    }

    // A route/direction that still runs on weekdays but lost its headway drops
    // out of every weekday frequency filter. Most of an agency at once is the
    // #710 failure (whole systems shown as limited), so that is red.
    if (lostDirections.length) {
      const share = lostDirections.length / liveDirections;
      const held = week ? lostDirections.filter(d => !week.movedByWeek(d.replace(/ d\d+$/, ''))) : lostDirections;
      const level: GateLevel = held.length / liveDirections >= HEADWAY_LOST_RED_SHARE && held.length >= HEADWAY_LOST_RED_MIN ? 'red' : 'yellow';
      flags.push(flag(slug, 'headway-lost', level,
        `${lostDirections.length} of ${liveDirections} weekday route/directions with a headway live have none now (${Math.round(share * 100)}%; ${lostDirections.slice(0, ROUTE_SHIFT_MAX_LISTED).join(', ')}${lostDirections.length > ROUTE_SHIFT_MAX_LISTED ? ', ...' : ''})`));
    }

    // A whole day type gone (all weekend service, #741) is red; a day type
    // falling well below live is yellow. An empty output is left to `empty`.
    if (live.dayFeatures && next.dayFeatures && next.counts.routes > 0) {
      const { lost, shrunk } = dayChanges(live, next);
      // CIV-4924 (Ryan picked 1): a live timetable ended long enough ago that Atlas no longer shows its figures
      // (endedScheduleHidden, the map's own test) is no baseline for a lost day type: METS's new feed drops Sundays
      // against a timetable that ended 2025-01-15. The day-shrunk check still runs.
      const liveLongEnded = endedScheduleHidden(input.service?.liveFeedExpiry ?? null, todayYmd);
      if (lost.length && !liveLongEnded) {
        const explained = !!week && lost.every(week.dayExplained);
        flags.push(flag(slug, 'day-lost', explained ? 'yellow' : 'red', `no route lines on ${lost.join(', ')} now (${dayCounts(live, next, lost)})${explained ? `; ${weekNote}` : ''}`));
      }
      if (shrunk.length) {
        flags.push(flag(slug, 'day-shrunk', 'yellow',
          `route lines on ${shrunk.join(', ')} fall below ${Math.round(DAY_SHRUNK_RATIO * 100)}% of live (${dayCounts(live, next, shrunk)})`));
      }
    }
  }

  // CIV-6258: the feed lists weekday service but no trip runs on a weekday. Judged from the feed alone, so it holds where
  // day-lost has no baseline (a new agency, or a live timetable that ended long ago: how Moose Jaw's file went out). Live
  // data with no weekdays either is already that way, so holding it would change nothing.
  const weekdayServices = input.service?.weekdayWithoutTrips ?? [];
  if (weekdayServices.length && next.counts.routes > 0 && !next.dayFeatures?.Weekday) {
    const message = `the feed lists weekday service (${weekdayServices.slice(0, ROUTE_SHIFT_MAX_LISTED).join(', ')}) but no trip in it runs on a weekday`;
    flags.push(live?.dayFeatures && !live.dayFeatures.Weekday
      ? flag(slug, 'weekday-empty', 'yellow', `${message}; the live data is the same, so this does not block`)
      : flag(slug, 'weekday-empty', 'red', message));
  }

  for (const peer of peers) {
    if (peer.slug === slug || next.counts.routes === 0) continue;
    const level: GateLevel = peer.hidden ? 'yellow' : 'red';
    // CIV-7860: the message is printed in public logs, so a hidden agency isn't named there; `hiddenPeer` has it.
    const who = peer.hidden ? "a hidden agency's" : peer.slug;
    const note = peer.hidden ? ' (it is hidden, so this does not block)' : '';
    const named = (f: GateFlag): GateFlag => (peer.hidden ? { ...f, hiddenPeer: peer.slug } : f);
    if (peer.summary.contentHash === next.contentHash) {
      flags.push(named(flag(slug, 'duplicate', level, `route output is identical to ${who}${note}`)));
      continue;
    }
    const [small, large] = [next.routeSignatures.length, peer.summary.routeSignatures.length].sort((a, b) => a - b);
    if (small < DUPLICATE_MIN_ROUTES || small / large < DUPLICATE_SIMILARITY) continue;
    const similarity = routeSimilarity(next, peer.summary);
    if (similarity >= DUPLICATE_SIMILARITY) {
      flags.push(named(flag(slug, 'duplicate', level, `route output is ${Math.round(similarity * 100)}% the same as ${who} (lines and shape endpoints)${note}`)));
    }
  }

  // CIV-3282: another agency's routes under this slug. Red only when this run moves it there; live data already
  // in the same place is a config problem the audit lists, and holding it would stop every release.
  const center = configCenter(input.home?.center);
  if (center && next.counts.routes > 0 && next.placePoints?.length) {
    const message = wrongPlace(center, homeCheck(center, next.placePoints));
    if (message) {
      const liveToo = !!input.live?.placePoints?.length && !!wrongPlace(center, homeCheck(center, input.live.placePoints));
      flags.push(liveToo
        ? flag(slug, 'wrong-place', 'yellow', `${message}; the live data is the same, so this does not block`)
        : flag(slug, 'wrong-place', 'red', message));
    }
  }
  const nameMessage = feedNameMismatch(input.home?.names ?? [], input.home?.feedAgencyNames ?? []);
  if (nameMessage) flags.push(flag(slug, 'name-mismatch', 'yellow', nameMessage));

  const end = input.service?.end ?? null;
  if (end && /^\d{8}$/.test(end) && end < todayYmd) {
    const unchanged = !!live && live.contentHash === next.contentHash;
    const pinned = !!live && input.service?.pinnedExpiry === end;
    const usual = !!live && input.service?.usualAfterEnd === end;
    flags.push(unchanged
      ? flag(slug, 'expired', 'yellow', `service ended ${end}; output unchanged from live`)
      : pinned
        ? flag(slug, 'expired', 'yellow', `service ended ${end}; this exact feed is pinned (expiredFeedPin)`)
        : usual
          ? flag(slug, 'expired', 'yellow', `service ended ${end}; its usual week replaces the holiday or break week on show (CIV-6242)`)
          : flag(slug, 'expired', 'red', `service ended ${end}, before today (${todayYmd})`));
  }
  const start = input.service?.start ?? null;
  if (start && /^\d{8}$/.test(start) && start > todayYmd) {
    const liveExpiry = input.service?.liveFeedExpiry ?? null;
    const liveRunning = !!liveExpiry && /^\d{8}$/.test(liveExpiry) && liveExpiry >= todayYmd;
    flags.push(liveRunning
      ? flag(slug, 'future-start', 'red', `service does not start until ${start}, and the live timetable runs to ${liveExpiry}`)
      : flag(slug, 'future-start', 'yellow', `service does not start until ${start}`));
  }
  const calendarEnd = input.service?.calendarEnd ?? end;
  const placeholderAfter = addYearsYmd(todayYmd, PLACEHOLDER_EXPIRY_YEARS);
  if (calendarEnd && /^\d{8}$/.test(calendarEnd) && calendarEnd > placeholderAfter) {
    flags.push(flag(slug, 'placeholder-expiry', 'yellow',
      `calendar runs to ${calendarEnd}, more than ${PLACEHOLDER_EXPIRY_YEARS} years out; likely a placeholder, recorded expiry is capped`));
  }
  // CIV-5982: a placeholder calendar now reads as no end date even when feed_info's own end has passed (feedServiceEnd), so
  // the date check lets the feed through. Whether its trips still run is not something the feed can show (Simi Valley:
  // a 2022 timetable, feed_info ended 20230601, calendar to 2030), so new output holds for a look; output equal to live,
  // or a gate approval (config/gate-approvals.json), lets it through.
  const feedInfoEnd = input.service?.feedInfoEnd ?? null;
  const placeholderCalendar = !!calendarEnd && /^\d{8}$/.test(calendarEnd) && calendarEnd > placeholderAfter;
  if (placeholderCalendar && feedInfoEnd && /^\d{8}$/.test(feedInfoEnd) && feedInfoEnd < todayYmd && !(end && /^\d{8}$/.test(end) && end < todayYmd)) {
    const unchanged = !!live && live.contentHash === next.contentHash;
    flags.push(unchanged
      ? flag(slug, 'expired', 'yellow', `feed_info ended ${feedInfoEnd} under a placeholder calendar (to ${calendarEnd}); output unchanged from live`)
      : flag(slug, 'expired', 'red', `feed_info ended ${feedInfoEnd}, before today (${todayYmd}), and the calendar runs to a placeholder ${calendarEnd}: whether its trips still run needs a look`));
  }
  // CIV-6050: a hold keeps the live map up, so one that keeps a whole network on its holiday timetable is cleared first.
  // Never one for doubled timetables (CIV-6325): clearing that puts the doubled service on the map, and the kept one is the truer.
  const marked = week?.liveUnusual
    ? flags.map(f => (f.level === 'red' && f.flag !== 'stacked-timetables' ? { ...f, message: `${f.message}; CLEAR FIRST: the live map still shows a holiday or break week` } : f))
    : flags;
  return sortHolds(marked, gone, input.service?.contact ?? null);
}

/** The red flags a lost line explains: the losses themselves. */
const LOSS_FLAGS = new Set<GateFlagName>(['drop', 'empty', 'line-lost']);

/**
 * CIV-3979 (Ryan picked "1" on CIV-3975): every red flag gets who it goes to and the gate's own cause. A lost line whose
 * calendar contradicts its own name ("Nov - May" ending Dec 1) holds for the publisher, and so do the losses it explains
 * (drop, empty, line-lost); so do a feed whose weekday calendar has no trips (CIV-6258) and one running two timetables at once (CIV-6325); everything else red goes to Ryan with its message as proof. Passes need nothing here: an
 * ID-only change, a seasonal pause and a same-season match are already yellow.
 */
export function sortHolds(flags: GateFlag[], gone: readonly LostLine[], contact: string | null): GateFlag[] {
  const contradictions = gone.filter(g => g.contradiction);
  return flags.map(f => {
    if (f.level !== 'red') return f;
    if (contradictions.length && LOSS_FLAGS.has(f.flag)) {
      return { ...f, sort: 'publisher' as const, cause: `broken feed: ${contradictions.map(g => g.contradiction).join('; ')}`, contact };
    }
    if (f.flag === 'weekday-empty' || f.flag === 'stacked-timetables') return { ...f, sort: 'publisher' as const, cause: `broken feed: ${f.message}`, contact };
    return { ...f, sort: 'ryan' as const, cause: `needs Ryan: ${f.flag}: ${f.message}` };
  });
}

/** CIV-3979: an agency's outcome from its red flags: 'publisher' when every one is a publisher hold, else 'ryan'; null when none. */
export function agencySort(flags: readonly GateFlag[], slug: string): HoldSort | null {
  const reds = flags.filter(f => f.slug === slug && f.level === 'red' && !f.allowed);
  if (!reds.length) return null;
  return reds.every(f => f.sort === 'publisher') ? 'publisher' : 'ryan';
}

/** Agencies whose registry location is near a point, as duplicate-check peers that are not in the run. */
export function nearbySlugs(
  agencies: Array<{ slug: string; center?: number[] | null; bbox?: number[] | null }>,
  point: [number, number] | null,
  maxKm = 100,
): string[] {
  if (!point) return [];
  const [lon, lat] = point;
  return agencies.filter(agency => {
    const bbox = agency.bbox;
    if (Array.isArray(bbox) && bbox.length === 4 && lat >= bbox[0] && lat <= bbox[2] && lon >= bbox[1] && lon <= bbox[3]) return true;
    const center = agency.center;
    if (!Array.isArray(center) || center.length < 2) return false;
    const dLat = (center[0] - lat) * 111;
    const dLon = (center[1] - lon) * 111 * Math.cos((lat * Math.PI) / 180);
    return Math.hypot(dLat, dLon) <= maxKm;
  }).map(agency => agency.slug);
}

export interface GateCandidate {
  slug: string;
  next: ArtifactSummary;
  service?: ServiceWindow;
  home?: AgencyHome;
}

export interface RegistryAgency extends ShowsEntry {
  slug: string;
  center?: number[] | null;
  bbox?: number[] | null;
}

/**
 * Evaluate a whole run. Every candidate is compared with its live summary;
 * duplicate peers are the other candidates (as they will be published) plus
 * the live output of registry agencies near each candidate that are not in
 * the run, plus every hidden or staged registry agency wherever it is. A match
 * with a hidden or staged agency is yellow (the copy does not reach users,
 * #621, #674); a hidden candidate is still red against a visible peer
 * (sun-tran vs slorta, #615). Publish passes only the hidden and staged
 * agencies as registry, since the release holds every visible one.
 * `getHiddenLive` reads hidden peers (default `getLive`).
 * `getLive` should cache: a slug can be asked for more than once.
 */
export async function evaluateRun(options: {
  candidates: GateCandidate[];
  getLive: (slug: string) => Promise<ArtifactSummary | null>;
  registry: RegistryAgency[];
  /** Today for the expiry flags: one date, or each agency's own local date (agencyTodayYmd). */
  todayYmd: string | ((slug: string) => string);
  allowMissingLive: boolean;
  getHiddenLive?: (slug: string) => Promise<ArtifactSummary | null>;
  /** CIV-7203: the agencies the live release lists (liveReleaseAgencies). */
  liveListed?: ReadonlySet<string>;
  /** Outputs already produced earlier in the same run (refresh gates one agency at a time). */
  extraPeers?: GatePeer[];
  concurrency?: number;
}): Promise<GateFlag[]> {
  const extraPeers = options.extraPeers ?? [];
  const inRun = new Set([...options.candidates.map(c => c.slug), ...extraPeers.map(p => p.slug)]);
  const concurrency = Math.max(1, options.concurrency ?? 6);
  const queue = [...options.candidates];
  const flags: GateFlag[] = [];
  const notPeers = new Set(options.registry.filter(a => !agencyShowsPublicly(a)).map(a => a.slug));
  const runPeers: GatePeer[] = [...options.candidates.map(c => ({ slug: c.slug, summary: c.next })), ...extraPeers]
    .map(peer => (notPeers.has(peer.slug) ? { ...peer, hidden: true } : peer));
  const getHiddenLive = options.getHiddenLive ?? options.getLive;
  const hiddenPeers: GatePeer[] = [];
  for (const slug of notPeers) {
    if (inRun.has(slug)) continue;
    const summary = await getHiddenLive(slug).catch((error: unknown) => {
      // CIV-7860: the reader's error names the file, and so the agency, in a public log.
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not read a hidden agency's live file: ${why.replace(/^Could not read \S+: /, '').replaceAll(slug, '(hidden)')}`);
    });
    if (summary) hiddenPeers.push({ slug, summary, hidden: true });
  }
  const worker = async () => {
    for (let candidate = queue.shift(); candidate; candidate = queue.shift()) {
      const live = await options.getLive(candidate.slug);
      const outside: GatePeer[] = [];
      for (const slug of nearbySlugs(options.registry, candidate.next.centroid)) {
        if (inRun.has(slug) || notPeers.has(slug)) continue;
        const summary = await options.getLive(slug);
        if (summary) outside.push({ slug, summary });
      }
      flags.push(...evaluateAgency(
        { slug: candidate.slug, live, next: candidate.next, service: candidate.service, allowMissingLive: options.allowMissingLive, inLiveRelease: options.liveListed?.has(candidate.slug), home: candidate.home },
        [...runPeers, ...outside, ...hiddenPeers],
        typeof options.todayYmd === 'function' ? options.todayYmd(candidate.slug) : options.todayYmd,
      ));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length || 1) }, worker));
  return flags;
}

