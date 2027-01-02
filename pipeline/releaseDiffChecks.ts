/** Release diff gate: the individual comparisons between live and new summaries (CIV-4129, split out of releaseDiff.ts). */
import { calendarNameOutlivesEnd, type EndedRoute } from './seasonalPause.js';
import { TIER_RANK } from './headway-utils.js';
import { weekEvidence, withOutLines } from './releaseDiffWeek.js';
import { type GateFlag, halvesOrDoubles, ROUTE_SHIFT_TIER_STEPS, SPAN_SHIFT_MINUTES, publicTier, ROUTE_SHIFT_MAX_LISTED, routeIdOfSignature, RENAME_END_METERS, RENAME_GENERIC_WORDS, LIVE_END_GAP_DAYS, GATE_DAYS, DAY_SHRUNK_RATIO, DAY_SHRUNK_MIN_LIVE } from './releaseDiffRules.js';
import { lineNumber } from './lineNumber.js';
import { type ArtifactSummary, type ServiceWindow } from './releaseDiffSummary.js';
import { EARTH_RADIUS_M } from '../shared/rules/limits.js';
import { outputDropRefusal, type ArtifactCounts } from './dropGuard.js';

const signatureSets = new WeakMap<ArtifactSummary, Set<string>>();

/** Jaccard similarity of two agencies' route signatures. */
export function routeSimilarity(a: ArtifactSummary, b: ArtifactSummary): number {
  if (!a.routeSignatures.length || !b.routeSignatures.length) return 0;
  let setB = signatureSets.get(b);
  if (!setB) { setB = new Set(b.routeSignatures); signatureSets.set(b, setB); }
  const shared = a.routeSignatures.filter(sig => setB.has(sig)).length;
  return shared / (a.routeSignatures.length + b.routeSignatures.length - shared);
}

export interface HeadwayShift {
  compared: number;
  shifted: string[];
  /** Per shifted route, what changed ("Saturday midday 15->30 min"). */
  examples: Record<string, string>;
}

/**
 * Routes whose map filter value halves or doubles in any day and period (CIV-117 item 2): the same
 * worst-direction rule the visible frequency filter applies, on weekends too. `compared` and `shifted`
 * count routes; `examples` names each shifted route's first changed cell. Summaries without
 * filterHeadways (older reports) compare the weekday medians as before.
 */
export function headwayShift(live: ArtifactSummary, next: ArtifactSummary): HeadwayShift {
  if (!live.filterHeadways || !next.filterHeadways) {
    const shifted: string[] = [];
    const examples: Record<string, string> = {};
    let compared = 0;
    for (const [routeId, before] of Object.entries(live.weekdayHeadways)) {
      const after = next.weekdayHeadways[routeId];
      if (after == null) continue;
      compared++;
      if (halvesOrDoubles(before, after)) { shifted.push(routeId); examples[routeId] = `${before}->${after} min`; }
    }
    return { compared, shifted: shifted.sort(), examples };
  }
  const comparedRoutes = new Set<string>();
  const examples: Record<string, string> = {};
  for (const [key, before] of Object.entries(live.filterHeadways)) {
    const after = next.filterHeadways[key];
    if (after == null) continue;
    const [day, period, ...rest] = key.split('|');
    const routeId = rest.join('|');
    comparedRoutes.add(routeId);
    if (examples[routeId] == null && halvesOrDoubles(before, after)) examples[routeId] = `${day} ${period} ${before}->${after} min`;
  }
  return { compared: comparedRoutes.size, shifted: Object.keys(examples).sort(), examples };
}

/**
 * CIV-2335: a headway-shift that is the season changing. `lastYear` is the agency's output read from
 * its feed of the same date a year earlier. It matches when every day/period/route cell that halves
 * or doubles against live is also in last year's output and does not halve or double against it:
 * the new timetable is last year's same-season one coming back. The same halves-or-doubles rule as
 * headwayShift, so no new threshold. Summaries without filterHeadways compare weekday medians.
 */
export function sameSeasonMatch(live: ArtifactSummary, lastYear: ArtifactSummary, next: ArtifactSummary): { matched: boolean; checked: number; unmatched: string[] } {
  const useCells = !!(live.filterHeadways && next.filterHeadways && lastYear.filterHeadways);
  const [liveCells, nextCells, lastCells] = useCells
    ? [live.filterHeadways!, next.filterHeadways!, lastYear.filterHeadways!]
    : [live.weekdayHeadways, next.weekdayHeadways, lastYear.weekdayHeadways];
  let checked = 0;
  const unmatched: string[] = [];
  for (const [key, before] of Object.entries(liveCells)) {
    const after = nextCells[key];
    if (after == null || !halvesOrDoubles(before, after)) continue;
    checked++;
    const then = lastCells[key];
    if (then == null) unmatched.push(`${key.replace(/\|/g, ' ')} not in last year's feed`);
    else if (halvesOrDoubles(then, after)) unmatched.push(`${key.replace(/\|/g, ' ')} ${then}->${after} min against last year`);
  }
  return { matched: checked > 0 && unmatched.length === 0, checked, unmatched };
}

/** Where the same-season comparison's last-year output came from, for the flag message. */
export interface SameSeasonSource {
  /** The archived zip's key, or another source's name. */
  feed: string;
  /** The date last year's output was read at (YYYYMMDD). */
  readAt: string;
}

/**
 * CIV-2335: turn an agency's red headway-shift into a yellow one when the new output matches the
 * same season last year (sameSeasonMatch), naming the feed it matched. Other flags are unchanged.
 */
export function acceptSameSeason(flags: GateFlag[], slug: string, source: SameSeasonSource): GateFlag[] {
  return headwayShiftToYellow(flags, slug, `matches the same season last year (${source.feed}, read at ${source.readAt}), let through as seasonal`);
}

/** An agency's red headway-shift as a yellow one with a note on why it went through; other flags unchanged. */
function headwayShiftToYellow(flags: GateFlag[], slug: string, note: string): GateFlag[] {
  return flags.map(f => (f.slug === slug && f.flag === 'headway-shift' && f.level === 'red'
    ? (({ sort: _sort, cause: _cause, ...rest }) => ({ ...rest, level: 'yellow' as const, message: `${f.message}; ${note}` }))(f)
    : f));
}

/** A pass a refresh recorded on the agency, kept while that refresh's artifact is the agency's current one. */
function acceptRecorded<M extends { refreshedAt?: string }>(
  flags: GateFlag[],
  agencies: ReadonlyArray<{ slug: string; lastRefreshedAt?: unknown; sameSeasonMatch?: unknown; newPeriodMatch?: unknown; calendarSwitchMatch?: unknown }>,
  field: 'sameSeasonMatch' | 'newPeriodMatch' | 'calendarSwitchMatch',
  complete: (match: M) => boolean,
  accept: (flags: GateFlag[], slug: string, match: M) => GateFlag[],
): GateFlag[] {
  let out = flags;
  for (const agency of agencies) {
    const match = agency[field] as M | null | undefined;
    if (!match || !complete(match) || !match.refreshedAt || match.refreshedAt !== agency.lastRefreshedAt) continue;
    if (hasRedHeadwayShift(out, agency.slug)) out = accept(out, agency.slug, match);
  }
  return out;
}

/**
 * publish-data-release has no archive access: it lets through the same-season match refresh recorded
 * on the agency (sameSeasonMatch) while that refresh's artifact is still the agency's current one.
 */
export function acceptRecordedSameSeason(
  flags: GateFlag[],
  agencies: ReadonlyArray<{ slug: string; lastRefreshedAt?: unknown; sameSeasonMatch?: unknown }>,
): GateFlag[] {
  return acceptRecorded<SameSeasonSource & { refreshedAt?: string }>(flags, agencies, 'sameSeasonMatch', m => Boolean(m.feed && m.readAt), acceptSameSeason);
}

/** CIV-5219: the live and new schedule periods behind a new-schedule pass (YYYYMMDD-YYYYMMDD each). */
export interface NewPeriodSource {
  live: string;
  next: string;
}

/**
 * CIV-5219 (Ryan, 2026-12-12: "But 1"): turn an agency's red headway-shift into a yellow one, listed
 * in the report, when the agency's new schedule has a different date range from the live one and
 * has started (schedulePeriod.isNewStartedPeriod). Same-schedule changes stay red. Other flags are unchanged.
 */
export function acceptNewPeriod(flags: GateFlag[], slug: string, source: NewPeriodSource): GateFlag[] {
  return headwayShiftToYellow(flags, slug, `the agency's new schedule (${source.next}, live ${source.live}) has started, let through as a new schedule`);
}

/**
 * CIV-5547 (Strategy on CIV-5065, NC State Wolfline 2026-12-14: break service from Dec 10, weekday trips 678 -> 270, the
 * term back Jan 11): the new zip is the very file the live figures were built from, so a headway-shift can only come from
 * the feed's own calendar moving to other dated services (a university break or term, a season the agency wrote into the
 * same file). Nothing in the data changed, so the agency's own schedule for the new week is the accurate one to show. The
 * CIV-5219 period check can't see it: the calendar rows' date range is the same file's. Only a headway-shift turns
 * yellow; a drop (lost routes, stops or trips) still holds.
 * The same timetable counts as the same feed too (live2, CIV-5547): Passio republishes Wolfline about monthly with new
 * calendar and feed_info dates, so the term's return on Jan 11 comes in a new file. Its trips and stop times
 * (timetableContentKey, which leaves calendars out) are the live ones, so every dated service, the term's and the
 * break's, is in both files and only the calendar's dates moved.
 */
export function isSameFeedCalendarSwitch(opts: {
  liveDigest: string | null; nextDigest: string | null; liveWeek: string | null | undefined; nextWeek: string | null | undefined;
  liveTimetableKey?: string | null; nextTimetableKey?: string | null;
}): boolean {
  const sameFile = !!opts.liveDigest && opts.liveDigest === opts.nextDigest;
  const sameTimetable = !!opts.liveTimetableKey && opts.liveTimetableKey === opts.nextTimetableKey;
  // CIV-8149: the week alone. '+w...' names our watched-speed entries (watchKeyForSlug), so a change to that list is not a new week.
  const week = (key: string | null | undefined) => key?.split('+')[0];
  return Boolean((sameFile || sameTimetable) && week(opts.liveWeek) && week(opts.nextWeek) && week(opts.liveWeek) !== week(opts.nextWeek));
}

/** CIV-5547: the live and new service weeks behind a calendar switch (the refresh's week keys). */
export interface CalendarSwitchWeeks { live: string; next: string }

/** CIV-5547: let a same-file calendar switch through as the agency's new schedule (yellow, listed). */
export function acceptCalendarSwitch(flags: GateFlag[], slug: string, weeks: CalendarSwitchWeeks): GateFlag[] {
  return headwayShiftToYellow(flags, slug, `the same feed file switches to other dated service (week ${weeks.next}, live week ${weeks.live}), let through as the agency's own calendar`);
}

/** publish-data-release has no archive access: it lets through the new-schedule pass refresh recorded while that refresh's artifact is current. */
export function acceptRecordedNewPeriod(
  flags: GateFlag[],
  agencies: ReadonlyArray<{ slug: string; lastRefreshedAt?: unknown; newPeriodMatch?: unknown }>,
): GateFlag[] {
  return acceptRecorded<NewPeriodSource & { refreshedAt?: string }>(flags, agencies, 'newPeriodMatch', m => Boolean(m.live && m.next), acceptNewPeriod);
}

/**
 * CIV-6050: publish-data-release lets through the calendar switch the refresh or the rebuild recorded, as it does a new
 * schedule: one it didn't know of refused the whole release, and a holiday week has many.
 */
export function acceptRecordedCalendarSwitch(
  flags: GateFlag[],
  agencies: ReadonlyArray<{ slug: string; lastRefreshedAt?: unknown; calendarSwitchMatch?: unknown }>,
): GateFlag[] {
  return acceptRecorded<CalendarSwitchWeeks & { refreshedAt?: string }>(flags, agencies, 'calendarSwitchMatch', m => Boolean(m.live && m.next), acceptCalendarSwitch);
}

/** True when the agency has a red headway-shift flag, the one the same-season check can answer. */
export function hasRedHeadwayShift(flags: GateFlag[], slug: string): boolean {
  return flags.some(f => f.slug === slug && f.flag === 'headway-shift' && f.level === 'red');
}

/**
 * Routes whose weekday service changes a lot on their own: the tier moves
 * ROUTE_SHIFT_TIER_STEPS or more, or the headway halves or doubles. Unlike
 * headwayShift's share thresholds this catches one wrong route at a small
 * agency (waco TL-32 60 -> 25, clemson-cat TL-69 infrequent -> 20, #707).
 * Returns one description per route, sorted by route ID, plus the
 * route/directions that lost their weekday headway (#710): compared per route
 * AND direction, a live route/direction with a weekday headway that still runs
 * on weekdays but has none now. Route/directions gone entirely are left to the
 * drop guard. `liveDirections` counts the live route/directions with a headway.
 */
export function routeShifts(live: ArtifactSummary, next: ArtifactSummary): { shifted: string[]; lost: string[]; gained: string[]; liveDirections: number } {
  const [liveTiers, nextTiers] = [live.weekdayTiers, next.weekdayTiers];
  const ids = new Set([...Object.keys(live.weekdayHeadways), ...Object.keys(liveTiers)]);
  // CIV-1162: the route's value as riders see it, the map filter's all-day value per day type (the worst direction), not
  // a median over its rows: a headsign fix that splits one row in two moved SEPTA T5's median 10 -> 21 while every rider
  // still saw every 10. Summaries without filterHeadways (older reports) compare the weekday medians as before.
  const riderValues = (summary: ArtifactSummary, routeId: string): Array<[string, number | undefined]> =>
    live.filterHeadways && next.filterHeadways
      ? GATE_DAYS.map(day => [day, summary.filterHeadways![`${day}|all|${routeId}`]])
      : [['Weekday', summary.weekdayHeadways[routeId]]];
  const shifted: string[] = [];
  for (const routeId of [...ids].sort()) {
    const parts: string[] = [];
    const [tierBefore, tierAfter] = [liveTiers[routeId], nextTiers[routeId]];
    const [publicBefore, publicAfter] = [publicTier(tierBefore), publicTier(tierAfter)];
    const tierMoved = publicBefore != null && publicAfter != null && Math.abs(TIER_RANK[publicBefore] - TIER_RANK[publicAfter]) >= ROUTE_SHIFT_TIER_STEPS;
    if (tierMoved) parts.push(`tier ${publicBefore}->${publicAfter}`);
    const before = riderValues(live, routeId), after = riderValues(next, routeId);
    // Weekday reads as before ("60->25 min"); a weekend day is named ("Saturday 30->60 min").
    const label = (day: string) => (day === 'Weekday' ? '' : `${day} `);
    const moved = before.map(([day, b], i) => [day, b, after[i][1]] as const)
      .filter(([, b, a]) => b != null && a != null && halvesOrDoubles(b, a));
    if (moved.length) parts.push(...moved.map(([day, b, a]) => `${label(day)}${b}->${a} min`));
    else if (tierMoved) {
      const [day, b] = before[0]; const a = after[0][1];
      if (b != null && a != null) parts.push(`${label(day)}${b}->${a} min`);
    }
    if (parts.length) shifted.push(`${routeId} ${parts.join(', ')}`);
  }
  const liveWithHeadway = Object.keys(live.weekdayDirectionHeadway).filter(key => live.weekdayDirectionHeadway[key]);
  const lost = liveWithHeadway
    .filter(key => next.weekdayDirectionHeadway[key] === false)
    .sort()
    .map(key => {
      const [routeId, directionId] = [key.slice(0, key.lastIndexOf('|')), key.slice(key.lastIndexOf('|') + 1)];
      return directionId === '' ? routeId : `${routeId} d${directionId}`;
    });
  return { shifted, lost, gained: gainedWeekdayRoutes(live, next), liveDirections: liveWithHeadway.length };
}

/**
 * Routes live had only on non-weekday lines (no weekday rows at all) that the
 * new output now runs on weekdays (#714). routeShifts compares routes from the
 * live side's weekday rows, so a route gaining weekday service was never
 * checked and a wrong headway on it passed silently. Routes absent from live
 * entirely are new routes, left to the drop/route-count checks. One description
 * per route, sorted by route ID, with its new median weekday headway.
 */
export function gainedWeekdayRoutes(live: ArtifactSummary, next: ArtifactSummary): string[] {
  const routeIdOf = (key: string) => key.slice(0, key.lastIndexOf('|'));
  const liveRoutes = new Set(live.routeSignatures.map(routeIdOfSignature));
  const liveWeekdayRoutes = new Set(Object.keys(live.weekdayDirectionHeadway).map(routeIdOf));
  const gained = new Set<string>();
  for (const key of Object.keys(next.weekdayDirectionHeadway)) {
    const routeId = routeIdOf(key);
    if (liveRoutes.has(routeId) && !liveWeekdayRoutes.has(routeId)) gained.add(routeId);
  }
  return [...gained].sort().map(routeId => {
    const headway = next.weekdayHeadways[routeId];
    const tier = next.weekdayTiers[routeId];
    return `${routeId} new weekday service${headway != null ? `, ${headway} min` : tier ? `, tier ${tier}` : ', no headway'}`;
  });
}

/**
 * Day types whose route lines are gone (live had at least one, now none) and
 * day types that fell below DAY_SHRUNK_RATIO of live (live at least
 * DAY_SHRUNK_MIN_LIVE). A day is never in both lists. Empty when either
 * summary lacks day counts.
 */
export function dayChanges(live: ArtifactSummary, next: ArtifactSummary): { lost: string[]; shrunk: string[] } {
  const lost: string[] = [];
  const shrunk: string[] = [];
  if (!live.dayFeatures || !next.dayFeatures) return { lost, shrunk };
  for (const day of GATE_DAYS) {
    const [before, after] = [live.dayFeatures[day] ?? 0, next.dayFeatures[day] ?? 0];
    if (before > 0 && after === 0) lost.push(day);
    else if (before >= DAY_SHRUNK_MIN_LIVE && after < before * DAY_SHRUNK_RATIO) shrunk.push(day);
  }
  return { lost, shrunk };
}

export const dayCounts = (live: ArtifactSummary, next: ArtifactSummary, days: string[]) =>
  days.map(day => `${day} ${live.dayFeatures?.[day] ?? 0} -> ${next.dayFeatures?.[day] ?? 0}`).join(', ');

/**
 * Flags for one agency. `peers` are other agencies' summaries as they will be
 * after this publish (their new output when it is in the same run, otherwise
 * what is live).
 */
/**
 * CIV-5563 (WSF): the lines live has that the new output lacks and that have trips in the anchor week (the week after the run
 * date), read from the new artifact's anchorWeekRoutes. A line running now never passes as plain: not as a seasonal pause, an
 * own end, a seasonal line or an ended live feed. Only a rename (the line is on the map under its new name) still passes.
 */
export function linesWithAnchorWeekTrips(live: ArtifactSummary, next: ArtifactSummary): Set<string> {
  const anchored = new Set(next.anchorWeekRoutes ?? []);
  if (anchored.size === 0) return new Set();
  const nextLines = new Set(next.routeSignatures.map(routeIdOfSignature));
  const out = new Set<string>();
  for (const line of new Set(live.routeSignatures.map(routeIdOfSignature))) {
    if (!nextLines.has(line) && (live.lineRouteIds?.[line] ?? [line]).some(id => anchored.has(id))) out.add(line);
  }
  return out;
}

/**
 * A seasonal pause (CIV-1076): the feed is current, and every route live has that the new output lacks
 * has trips later in the same feed. Returns the note for the flag, or null. A partial zip (Miami) or a
 * route that never runs again leaves a missing route unlisted, so the flag stays red.
 */
export function seasonalPause(live: ArtifactSummary, next: ArtifactSummary, serviceEnd: string | null, todayYmd: string): string | null {
  if (serviceEnd && /^\d{8}$/.test(serviceEnd) && serviceEnd < todayYmd) return null;
  // CIV-5563: a line with trips in the anchor week is running now, not paused.
  if (linesWithAnchorWeekTrips(live, next).size > 0) return null;
  // CIV-3961: lines live has that the new output lacks; a line resumes on the first date any of its live route ids does.
  const resumingIds = next.resumingRoutes ?? {};
  const nextRoutes = new Set(next.routeSignatures.map(routeIdOfSignature));
  const missing = [...new Set(live.routeSignatures.map(routeIdOfSignature))].filter(id => !nextRoutes.has(id)).sort();
  const resuming: Record<string, string> = {};
  for (const line of missing) {
    const dates = (live.lineRouteIds?.[line] ?? [line]).map(id => resumingIds[id]).filter((d): d is string => !!d).sort();
    if (dates.length) resuming[line] = dates[0];
  }
  if (missing.length === 0 || missing.some(id => !resuming[id])) return null;
  const restart = missing.map(id => resuming[id]).sort()[0];
  const listed = missing.slice(0, ROUTE_SHIFT_MAX_LISTED).map(id => `${id} ${resuming[id]}`).join(', ');
  return `seasonal pause: ${missing.length} line${missing.length === 1 ? '' : 's'} run again later in this feed, first on ${restart} (${listed}${missing.length > ROUTE_SHIFT_MAX_LISTED ? ', ...' : ''})`;
}

/**
 * CIV-3974: every line live has that the new output lacks, each with the end of the calendar that served it last, "not in
 * the feed", or (CIV-6064) the date it runs again later in the feed. None is left out, whatever the reason. A
 * calendar whose name says it runs past its own end ("Nov - May" ending Dec 1) is called out. Listed whatever the share,
 * so 3 lost lines of 150 are seen as well as 3 of 12 (Advance Transit, #2074; Dutchess County, #1313).
 */
export interface LostLine {
  line: string;
  text: string;
  contradiction?: string;
  /**
   * CIV-4307: why the gate passes this line (renamed, or its live feed ended before this one starts); CIV-4398: or its own
   * calendar ends before the feed does ('own-end'), or its own live service ended before its live feed did ('seasonal');
   * CIV-6064: or it runs again later in this feed ('later'; CIV-6050: in an ordinary week, about as live has it); CIV-6050: or
   * the live file itself has none of its trips this week ('same-file'), or it was out already and this file ends too soon to
   * say ('still-out'); CIV-7883: or it is one of two agencies' shared routes and the other shows it ('shown-elsewhere').
   * Listed, not held.
   */
  pass?: string;
  /** CIV-5675: the date the line runs again later in this feed, where it does (so the gate never says "no later service"). */
  later?: string;
}

/** A long name without its own short-name prefix ("40x - Sonoma, Petaluma" is "sonoma, petaluma"), for the rename match. */
export function bareLongName(longName: string, shortName: string): string {
  const name = longName.trim().toLowerCase().replace(/\s+/g, ' ');
  const prefix = shortName.trim().toLowerCase();
  if (!prefix || !name.startsWith(prefix)) return name;
  const rest = name.slice(prefix.length).match(/^\s*[-:–—]\s*(.*)$/);
  return rest ? rest[1] : name;
}

function signatureEnds(summary: ArtifactSummary, line: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const sig of summary.routeSignatures) {
    if (routeIdOfSignature(sig) !== line) continue;
    for (const pt of sig.split('|').slice(-2)) {
      const [lon, lat] = pt.split(',').map(Number);
      if (Number.isFinite(lon) && Number.isFinite(lat)) out.push([lon, lat]);
    }
  }
  return out;
}

function metersBetween(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const x = (b[0] - a[0]) * rad * Math.cos(((a[1] + b[1]) / 2) * rad);
  const y = (b[1] - a[1]) * rad;
  return Math.sqrt(x * x + y * y) * EARTH_RADIUS_M;
}

/** A name's distinctive words: lower case, split on anything but letters and digits, generic words left out (CIV-5041). */
export function distinctiveNameWords(name: string): Set<string> {
  const generic = new Set(RENAME_GENERIC_WORDS);
  return new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !generic.has(w)));
}

/**
 * The new line a lost line was renamed to, and how: 'same' (CIV-4307: the same long name once each drops its short-name
 * prefix) or, failing that, 'similar' (CIV-5041: one name's distinctive words all appear in the other's, the most shared
 * first; METS's "Road Fulton Road" became "3 - Fulton Road"). Either way an end must be within RENAME_END_METERS of the old line's.
 */
export function renameOf(live: ArtifactSummary, next: ArtifactSummary, line: string, newLines: readonly string[]): { line: string; how: 'same' | 'similar' } | null {
  const oldName = live.lineLongNames?.[line];
  if (!oldName) return null;
  const bare = bareLongName(oldName, line);
  const oldEnds = signatureEnds(live, line);
  const endsMeet = (candidate: string) => {
    const ends = signatureEnds(next, candidate);
    return oldEnds.some(a => ends.some(b => metersBetween(a, b) <= RENAME_END_METERS));
  };
  const named = newLines.filter(candidate => next.lineLongNames?.[candidate]);
  const same = named.find(candidate => bareLongName(next.lineLongNames![candidate], candidate) === bare && endsMeet(candidate));
  if (same) return { line: same, how: 'same' };
  const oldWords = distinctiveNameWords(bare);
  let best: { line: string; shared: number } | null = null;
  for (const candidate of named) {
    const words = distinctiveNameWords(bareLongName(next.lineLongNames![candidate], candidate));
    const shared = [...words].filter(w => oldWords.has(w)).length;
    // One name's words all within the other's: "USI" in "USI BLUE", not "Sonoma, Petaluma" against "Sonoma Plaza Loop".
    const nested = shared > 0 && (shared === words.size || shared === oldWords.size);
    if (nested && (!best || shared > best.shared) && endsMeet(candidate)) best = { line: candidate, shared };
  }
  return best ? { line: best.line, how: 'similar' } : null;
}

/** Whole days from one YYYYMMDD date to another, or -Infinity when either isn't a date. */
function daysBetween(from: string, to: string): number {
  const ms = (d: string) => /^\d{8}$/.test(d) ? Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) : NaN;
  const days = (ms(to) - ms(from)) / 86400000;
  return Number.isFinite(days) ? days : -Infinity;
}

export function lostLines(liveOutput: ArtifactSummary, next: ArtifactSummary, service?: ServiceWindow): LostLine[] {
  // CIV-6050: the lines live left out for a holiday or a break are looked for too, until they run again.
  const live = withOutLines(liveOutput);
  const remembered = liveOutput.carriedService?.out ?? {};
  const resumingIds = next.resumingRoutes ?? {};
  const ended = next.endedRoutes ?? {};
  const nextLines = new Set(next.routeSignatures.map(routeIdOfSignature));
  const liveLines = new Set(live.routeSignatures.map(routeIdOfSignature));
  const missing = [...liveLines].filter(line => !nextLines.has(line)).sort();
  const newLines = [...nextLines].filter(line => !liveLines.has(line)).sort();
  // CIV-4307: every calendar the live feed has ended at least LIVE_END_GAP_DAYS before this feed starts, so a line it alone
  // ran ended with it (Sonoma 66X); a next-day handover stays held.
  const liveEnd = service?.liveFeedExpiry, start = service?.start;
  const liveEndedFirst = !!liveEnd && !!start && daysBetween(liveEnd, start) >= LIVE_END_GAP_DAYS;
  const feedEnd = service?.calendarEnd ?? service?.end ?? null;
  const anchored = linesWithAnchorWeekTrips(live, next);
  // CIV-5480: a new line that carries a lost line's route id is that line under a new name (ESTA 76755 "Purple" became
  // "Purple Line", held 5 days as lost). Matched by route id first; the name and ends test (renameOf) only where no id carries over.
  const newLineByRouteId = new Map<string, string>();
  for (const candidate of newLines) for (const id of next.lineRouteIds?.[candidate] ?? []) if (!newLineByRouteId.has(id)) newLineByRouteId.set(id, candidate);
  const week = weekEvidence(live, next);
  const out: LostLine[] = [];
  /** CIV-5563: a line with trips in the anchor week is listed without any pass, whatever else would let it through. */
  const add = (line: string, entry: LostLine) => {
    // A remembered line was out when the old file stopped, so 'ended' and 'seasonal', both read from the old file's dates, say
    // nothing of it. One the new file itself ends ('own-end') did end (CIV-4398).
    if (remembered[line] && (entry.pass === 'ended' || entry.pass === 'seasonal')) { out.push({ line: entry.line, text: `${entry.text}; it was out for a holiday or a break and has not come back` }); return; }
    out.push(anchored.has(line) && entry.pass ? { line: entry.line, text: `${entry.text}; but it has trips in the anchor week or the ordinary weeks around it`, ...(entry.contradiction ? { contradiction: entry.contradiction } : {}) } : entry);
  };
  for (const line of missing) {
    const elsewhere = service?.shownElsewhere?.[lineNumber(live, line)];
    if (elsewhere) { out.push({ line, text: `${line} left out here on purpose, shown under ${elsewhere}`, pass: 'shown-elsewhere' }); continue; }
    const ids = live.lineRouteIds?.[line] ?? [line];
    const sameId = ids.find(id => newLineByRouteId.has(id));
    if (sameId) { out.push({ line, text: `${line} renamed ${newLineByRouteId.get(sameId)} (same route id ${sameId})`, pass: 'renamed' }); continue; }
    const renamed = renameOf(live, next, line, newLines);
    if (renamed) { out.push({ line, text: `${line} renamed ${renamed.line} (${renamed.how === 'same' ? 'same name' : 'similar name'}, same ends)`, pass: 'renamed' }); continue; }
    if (week) {
      // CIV-6050: the file itself says whether the line is out for the week or gone.
      if (week.runsNow(line)) { out.push({ line, text: `${line} runs this week in the feed, but the new output lacks it` }); continue; }
      const back = week.backOn(line);
      if (back) { out.push({ line, text: `${line} not running this week; back on ${back} in this feed, about as live has it`, later: back, pass: 'later' }); continue; }
      // A new file that ends before its next ordinary week can't say; the line isn't on the live map, so nothing more is lost.
      if (week.endsFirst && remembered[line]) { out.push({ line, text: `${line} still out for a holiday or a break; this feed ends before its next ordinary week`, pass: 'still-out' }); continue; }
      if (week.sameFile) { out.push({ line, text: `${line} not running this week in the same feed file live was built from`, pass: 'same-file' }); continue; }
    }
    // CIV-5675 (Atlas-Internal#1736): a line kept here only by CIV-5563's anchor-week rule runs again later in this feed
    // (Intercity NL, Madison 81 and 82 after a campus break): it is in the feed, with no trips in the week read.
    const resumes = ids.map(id => resumingIds[id]).filter((d): d is string => !!d).sort()[0];
    // CIV-6064: one with no trips in the anchor week either is paused, so it passes, but it is always listed.
    if (resumes) { out.push({ line, text: `${line} has no trips in the week read; runs again later in this feed, first on ${resumes}${week ? ', but not in an ordinary week with about the service live has' : ''}`, later: resumes, ...(anchored.has(line) || week ? {} : { pass: 'later' }) }); continue; }
    const last = ids.map(id => ended[id]).filter((e): e is EndedRoute => !!e).sort((a, b) => b.end.localeCompare(a.end))[0];
    if (!last) {
      // CIV-4398: a seasonal line: its own service in the live feed ended before that feed did, and before this one starts
      // (UTA 667, a summer shuttle, at a next-day handover). Read from the live artifact's routeLastDates; older artifacts
      // lack it, so their lines stay held.
      const liveLast = ids.map(id => live.routeLastDates?.[id]).filter((d): d is string => !!d).sort().at(-1);
      const seasonal = !!liveLast && !!liveEnd && !!start && daysBetween(liveLast, liveEnd) > 0 && daysBetween(liveLast, start) > 0;
      add(line, liveEndedFirst
        ? { line, text: `${line} ended with the live feed on ${liveEnd}, before this feed starts ${start}`, pass: 'ended' }
        : seasonal
        ? { line, text: `${line} seasonal: its service ended ${liveLast}, before the live feed ended ${liveEnd}`, pass: 'seasonal' }
        : { line, text: `${line} not in the feed` });
      continue;
    }
    const outlives = calendarNameOutlivesEnd(last.name ?? last.service, last.end);
    const text = `${line} calendar "${last.name ?? last.service}" ended ${last.end}`;
    if (outlives) { out.push({ line, text: `${text}, though its name runs to ${outlives}`, contradiction: `${text}, though its name runs to ${outlives}` }); continue; }
    // CIV-4398 (Ryan's pick 1, 2026-12-07): "Let the gate pass a line that ends on its own date, or a seasonal line, and list
    // each one on the gate's report." A line whose own calendar ends before the feed does ended on its own date (OC Transpo
    // 404-406 event shuttles, calendar "12" to 20261219; SEPTA M1 Bus shuttle 940 to 20261219 in a feed to 20270220). With
    // the feed's end unknown, it stays held.
    const ownEnd = !!feedEnd && daysBetween(last.end, feedEnd) > 0;
    add(line, ownEnd ? { line, text: `${text}, before the feed ends ${feedEnd}`, pass: 'own-end' } : { line, text });
  }
  return out;
}

/** "H:MM" from minutes after the service day's midnight; past 24:00 stays past (25:10), as GTFS writes it. */
const spanClock = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(Math.round(minutes % 60)).padStart(2, '0')}`;

/**
 * CIV-3657: weekday route/directions in both live and the new output whose first or last trip start moved by
 * SPAN_SHIFT_MINUTES or more, each as 'routeId dir N first 6:10 -> 7:40'. Route/directions only one side has are left
 * to the drop and headway-lost checks.
 */
export function spanShifts(live: ArtifactSummary, next: ArtifactSummary): string[] {
  return spanShiftEntries(live, next).map(({ routeId, dir, parts }) => `${routeId}${dir === '' ? '' : ` dir ${dir}`} ${parts.join(', ')}`);
}

/** CIV-5570: the same shifts as spanShifts, structured, so a caller can name the lines (route/directions are keyed by line). */
export function spanShiftEntries(live: ArtifactSummary, next: ArtifactSummary): Array<{ routeId: string; dir: string; parts: string[] }> {
  if (!live.weekdaySpans || !next.weekdaySpans) return [];
  const out: Array<{ routeId: string; dir: string; parts: string[] }> = [];
  for (const [key, [liveFirst, liveLast]] of Object.entries(live.weekdaySpans).sort(([a], [b]) => a.localeCompare(b))) {
    const now = next.weekdaySpans[key];
    if (!now) continue;
    const parts: string[] = [];
    if (Math.abs(now[0] - liveFirst) >= SPAN_SHIFT_MINUTES) parts.push(`first ${spanClock(liveFirst)} -> ${spanClock(now[0])}`);
    if (Math.abs(now[1] - liveLast) >= SPAN_SHIFT_MINUTES) parts.push(`last ${spanClock(liveLast)} -> ${spanClock(now[1])}`);
    if (!parts.length) continue;
    out.push({ routeId: key.slice(0, key.lastIndexOf('|')), dir: key.slice(key.lastIndexOf('|') + 1), parts });
  }
  return out;
}

/**
 * CIV-4814: the live feed read again on the new output's own service week. The drop guard compares the published output,
 * read on the week its refresh chose, with the new one, read on this run's: GO Transit's Nov 27 output read a Sunday with
 * one-off Lakeshore West replacement buses (2104 departures) and its Dec 3 feed read Dec 13 (1669), a 21% "drop" with no
 * service lost (the Nov 27 feed read on Dec 13: 1643). Where the drop is only in a day's departures or stops served, the
 * refresh reads the live archive on the new week; a drop that holds there stays red.
 */
export interface SameWeekLive {
  /** The live archive key read again. */
  feed: string;
  /** The service week both were read on (its first date, YYYYMMDD). */
  weekStart: string;
  counts: ArtifactCounts;
}

/** True when the agency's red drop flag comes only from day counts (departures, stops served), never stops or lines. */
export function dropIsDayCountsOnly(live: ArtifactCounts | null | undefined, next: ArtifactCounts): boolean {
  if (!live || !outputDropRefusal(live, next)) return false;
  return outputDropRefusal({ ...live, stopsServed: {}, departures: {} }, next) == null;
}

/**
 * The agency's red drop flag, answered by the live feed read on the new week: yellow where nothing drops there (named,
 * with the same-week counts), red as before where the drop holds. Other flags are unchanged.
 */
export function acceptSameWeekDrop(flags: GateFlag[], slug: string, same: SameWeekLive, next: ArtifactCounts): GateFlag[] {
  const holds = outputDropRefusal(same.counts, next);
  return flags.map(f => {
    if (f.slug !== slug || f.flag !== 'drop' || f.level !== 'red') return f;
    return holds
      ? { ...f, message: `${f.message}; the live feed read on the same week (from ${same.weekStart}) drops too: ${holds}` }
      : { ...f, level: 'yellow' as const, message: `${f.message}; but read on the same week (from ${same.weekStart}, ${same.feed}) the live feed has no drop` };
  });
}

/** The reading as recorded on the agency: `forCounts` is the output it answered, so it never carries over to another. */
export type RecordedSameWeek = SameWeekLive & { forCounts: ArtifactCounts };

const sortedJson = (value: unknown): string => JSON.stringify(value, (_key, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);

/**
 * publish-data-release has no archive access: it applies the same-week reading the refresh or rebuild recorded, only
 * to the very output it was made for (same counts), so a reading never answers a later feed's drop.
 */
export function acceptRecordedSameWeek(
  flags: GateFlag[],
  agencies: ReadonlyArray<{ slug: string; sameWeekDrop?: unknown }>,
  nextCounts: (slug: string) => ArtifactCounts | null,
): GateFlag[] {
  let out = flags;
  for (const agency of agencies) {
    const same = agency.sameWeekDrop as Partial<RecordedSameWeek> | null | undefined;
    if (!same?.counts || !same.weekStart || !same.feed || !same.forCounts) continue;
    const next = nextCounts(agency.slug);
    if (!next || sortedJson(next) !== sortedJson(same.forCounts)) continue;
    if (out.some(f => f.slug === agency.slug && f.flag === 'drop' && f.level === 'red')) out = acceptSameWeekDrop(out, agency.slug, same as SameWeekLive, next);
  }
  return out;
}
