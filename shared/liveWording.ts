import { noDataText } from './noDataText.ts';
import { headwayEvery, headwayExactAmount } from './headwayText.ts';
import { agencyInSentence } from './agencyArticle.ts';
import { dateRange, longMonthDay } from './dateText.ts';
import { countOf, plural } from './overflowText.ts';
import { countText, countWord, percentText } from './numberText.ts';
import { speedText } from './unitText.ts';
import { gapText, minutesText, tenth } from './liveFormat.ts';
import { BUNCHED_GAP_SEC, GAPPED_FACTOR, LATE_ABOVE_MIN, onTimeWindow, type OnTimeWindow } from './rules/live.ts';

/**
 * Approved Live wording used in more than one place (tiles, page subtitles, link previews), kept here so the copies
 * cannot drift apart.
 */

/** What Late means, once, for every page, panel and the glossary (approved by Ryan 2026-10-17). Reads after "Late:". */
/** The route strip's delay legend (E22, Ryan, CIV-1075; CIV-2924 title): "Typical deviation: 1+ min ahead · On time · 1–3 min · 3+ min behind". The early step shows only when a stop is ahead. */
/** The name of how long a trip takes end to end, on Live and the map alike (Ryan, CIV-1160 question 6, 2026-11-13: "Trip time", not "Run time"). */
export const TRIP_TIME_LABEL = 'Trip time';
/** CIV-2924 (Ryan, 2026-11-25: "Typical delay" becomes "Typical deviation"; "Delay" is kept for the new clear-street measure). */
export const DELAY_LEGEND_TITLE = 'Typical deviation';

// The names of Live's measures and sections, each written once (CIV-1596). Every page, panel, table and glossary reads
// these; the style guard fails on a copy typed by hand in Live code.
/** The share of departures more than 5½ min behind: tile, column, map measure and glossary term. */
export const LATE_LABEL = 'Late';
/** The extra minutes riders wait beyond the scheduled gap: tile, section, map measure and glossary term. */
export const EXTRA_WAIT_LABEL = 'Extra wait';
/** The share of gaps too short or too long: tile, column, map measure and glossary term. */
export const BUNCHING_LABEL = 'Bunching';
/** The share of scheduled trips that ran, in a narrow column and the glossary. */
export const DELIVERED_LABEL = 'Delivered';
/** The same share as a tile, section title and sort choice. */
export const SERVICE_DELIVERED_TITLE = 'Service delivered';
/** The late-stops section and widget on the agency and route pages. */
export const LATE_STOPS_TITLE = 'Stops most often late';
/** The week table's section and caption. */
/** Ryan, 2026-11-27: "This Week vs. Last or smth" (sentence case). */
export const WEEK_COMPARE_TITLE = 'This week vs. last';
/**
 * #1831 (CIV-3001): the week table's scope line names the time of day its figures are for, where one is picked ("both
 * directions · Evening"), so they aren't read against the all-day late-by-hour chart below them (TTC 504: "Late 18%" for the
 * evening beside "8% late" for the whole day). The names are the period labels; nothing new.
 */
export const weekScopeText = (scope: string, periodLabel: string | null): string => (periodLabel ? `${scope} · ${periodLabel}` : scope);
/** The bunching section. */
export const BUNCHING_FORMS_TITLE = 'Where bunching forms';
/** The route strip's marked stretch where bunching starts, beside DELAY_STARTS_LABEL (CIV-1803). */
export const BUNCHING_FORMS_LABEL = 'Bunching forms';
/** The route strip's section. */
export const ALONG_ROUTE_TITLE = 'Along the route';
/** The share of trips in which a stretch's delay grows. */
export const GROWS_LABEL = 'Trips where it grows';
/** The stretch that adds the most minutes, in the delay build-up section. */
export const ADDS_MOST_TITLE = 'Stretch that adds the most';
/** The by-hour part of the bunching and build-up sections. */
export const BY_TIME_OF_DAY_TITLE = 'By time of day';

// Live words used in more than one place, each written once (CIV-1601).
/** "Not measured": a key entry, a link verdict, a map mark with no figure. */
export const NOT_MEASURED_LABEL = 'Not measured';
/** "not measured": the same, as a value inside a table cell or sentence. */
export const NOT_MEASURED_VALUE = 'not measured';
/** A stop with no delay figure, in its hover and card. */
export const DELAY_NOT_MEASURED = 'Delay not measured';
/** A chart or strip mark resting on sparse location reports (Ryan, CIV-1795: the approved hover line's words; was "Less exact"). */
export const LESS_EXACT_LABEL = 'Fewer location reports';
/** The back link from a report page to the Live map app. */
export const OPEN_LIVE_LABEL = 'Open Live';
/** The link from a report page to the same route or agency on the Live map. */
export const VIEW_ON_LIVE_MAP = 'View on Live map';
/** The direction pills' choice for both directions together. */
export const BOTH_DIRECTIONS_LABEL = 'Both directions';
/** The direction pills, table column and vehicle card row. */
export const DIRECTION_LABEL = 'Direction';
/** The vehicle card's rows (CIV-2024, Ryan: "label the number 'Vehicle', add 'Next stop' ... and 'Updated N sec ago'"). */
export const VEHICLE_LABEL = 'Vehicle';
export const NEXT_STOP_LABEL = 'Next stop';
/** CIV-2034 (Ryan, "1"): while the vehicle stands at a stop, the card says "At <stop>" instead of hiding the row. */
export const AT_STOP_LABEL = 'At';
/**
 * CIV-2033 (Ryan, 2026-12-04, "1": separate rows): the stop the vehicle last left, where its Status (how late or early)
 * was measured. CIV-5298 (Editorial under CIV-4304, 2026-12-12): "Left" became "Last stop passed", since Ryan found "Left"
 * could read as a direction ("the word "left" might be confusing"); the MCP's route_now already says "last stop passed".
 */
export const LEFT_STOP_LABEL = 'Last stop passed';
export const UPDATED_LABEL = 'Updated';
/** CIV-5301: the vehicle card's Follow button, an icon beside the flag (Ryan picked the icon only); these are its hover word and aria-label, "Following" while on. */
export const LIVE_FOLLOW_LABEL = 'Follow';
export const LIVE_FOLLOWING_LABEL = 'Following';
/** How long ago the feed placed the vehicle: "25 sec ago" under a minute, then whole minutes, "2 min ago" (CIV-2024). */
export const updatedAgoText = (ageSec: number): string => {
  const sec = Math.max(0, Math.round(ageSec));
  return sec < 60 ? `${sec} sec ago` : `${minutesText(Math.floor(sec / 60))} ago`;
};
/** A destination row's live gaps: the shortest to the longest gap between the vehicles on the road now, or one figure when
 * there is no range (all gaps the same to the tenth, or all under a minute). Ryan, 2026-11-28 (CIV-3158): units on both lines
 * "because sometimes it might not be in minutes", on their own lines. */
export type LiveRowGap = { from: number | null; longest: number; /** The typical (median) gap, which colours the row's dot. */ median: number };
/** The key a direction's shared stretch carries in the live gaps map, beside its destinations (CIV-3158 follow-up). */
export const LIVE_SHARED_GAP_KEY = '\u0000shared';
/**
 * CIV-5469 (Ryan picked 1, after "what does 'live 27 min' mean"): the live line says it is the space between the vehicles now,
 * "27 min apart now", "12–27 min apart now", "40 sec apart now"; replaces CIV-3158's "live 27 min".
 */
export const LIVE_LINE_TAIL = 'apart now';
const liveGapAmount = ({ from, longest }: LiveRowGap): string =>
  from != null && tenth(from) !== tenth(longest) ? `${tenth(from)}–${gapText(longest)}` : gapText(longest);
export const liveLineText = (gap: LiveRowGap): string => `${liveGapAmount(gap)} ${LIVE_LINE_TAIL}`;
/**
 * CIV-6089: the route list's short form of the same reading, "5–8 min apart": same amount and rounding, without "now"
 * because every row in that list is live already (the owner's example). The card keeps liveLineText's "apart now".
 */
export const liveApartText = (gap: LiveRowGap): string => `${liveGapAmount(gap)} apart`;
/** CIV-5469: the timetable's line under it, "scheduled 21 min apart", "scheduled 6–12 min apart", "scheduled 10 min apart until 5:05 PM" (replaces "schedule 21 min"). */
export const scheduleLineText = (amount: string): string => {
  // "apart" follows the figure, before any words after it: "scheduled 10 min apart until 5:05 PM".
  const m = amount.match(/^(\S+ (?:min|sec))(.*)$/);
  return m ? `scheduled ${m[1]} apart${m[2].replace(THEN_EVERY, ', then $1 min apart')}` : `scheduled ${amount}`;
};
/** CIV-5469 follow-up: a later figure reads the same way, "…, then every 12 min" -> "…, then 12 min apart" ("then every 17 from
 *  4:37 PM" -> "then 17 min apart from 4:37 PM"), so one line never mixes "apart" with "every". The lead word is the shared one. */
const EVERY_WORD = headwayEvery(1).slice(0, -headwayExactAmount(1).length).trim();
const THEN_EVERY = new RegExp(`, then ${EVERY_WORD} (\\S+?)(?: min)?(?=,| from|$)`);
/** The period picker's label. */
export const TIME_OF_DAY_LABEL = 'Time of day';
/** The heading over what else was measured in a stretch, and its glossary term (Ryan, CIV-1795 question 8, option a; was "Linked to"). */
export const LINKED_TO_TITLE = 'Also measured in this stretch';
/** A link verdict: its figure passes the set level, or not (Ryan, CIV-1795 question 8, option a; was "Linked" / "Not linked"). */
export const LINKED_LABEL = 'High';
export const NOT_LINKED_LABEL = 'Low';
/** A trip that ends before the line's end: a vehicle card tag and a trip pattern's kind. */
export const SHORT_TURN_LABEL = 'Turns back early';
/** The two kinds of bunching gap, in charts, legends and figures. */
export const TOO_CLOSE_LABEL = 'Too close together';
export const TOO_FAR_LABEL = 'Too far apart';
/** The share of gaps too short or too long, as a figure and column (CIV-1795: Live's two bunching words; was "Gaps off the schedule"). */
export const GAPS_OFF_SCHEDULE_LABEL = 'Too close or too far apart';
export const EARLY_STEP_LABEL = '1+ min ahead';
/** "behind", not "late": Late means more than 5½ min (E9); "behind" only on the last step (E22). */
/** A vehicle or stop on schedule; the delay legend's first step (CIV-1601). */
export const ON_TIME_LABEL = 'On time';
export const DELAY_STEP_LABELS = [ON_TIME_LABEL, '1–3 min', '3+ min behind'] as const;

/** How late is Late, the one place its words live (E9). */
export const LATE_LIMIT_TEXT = 'more than 5½ min';
/** Ryan, 2026-11-24 (CIV-2222), word for word: "Late is more than 5½ min behind schedule, unless the agency publishes its own limit, which we use instead." */
export const LATE_DEFINITION = `is ${LATE_LIMIT_TEXT} behind schedule, unless the agency publishes its own limit, which we use instead.`;
/**
 * CIV-2222: the on-time window a page's figures use, as a Live file records it (`v3.thresholds`) or from the agency's slug
 * (onTimeWindowWords). Absent fields read Atlas's window.
 */
export interface OnTimeWords { lateAtOrAboveMin?: number; earlyAtOrBelowMin?: number; onTimeWindowPublished?: boolean }
/** The window words for an agency, from shared/rules/live.ts. */
export const onTimeWindowWords = (slug: string | null | undefined): OnTimeWords => {
  const w = onTimeWindow(slug);
  return { lateAtOrAboveMin: w.lateAboveMin, earlyAtOrBelowMin: w.earlyAtOrBelowMin, onTimeWindowPublished: w.published };
};
const halfMinText = (n: number): string => (Number.isInteger(n) ? String(n) : `${Math.floor(n)}½`);
/** "more than 5½ min" for Atlas's window; the agency's own late limit where it publishes one ("more than 5 min", TTC). */
export const lateLimitText = (t?: OnTimeWords | null): string =>
  t?.lateAtOrAboveMin != null && t.lateAtOrAboveMin !== LATE_ABOVE_MIN ? `more than ${halfMinText(t.lateAtOrAboveMin)} min` : LATE_LIMIT_TEXT;
/**
 * CIV-5473 (Strategy's pick, handed over by Ryan: "This is silly ask Strategy"): the week table's one Late line, from the shared
 * limit words: "Late: more than 5½ min behind schedule." (TTC: "more than 5 min"). Why Atlas sets the limit (an agency that
 * publishes no window, N133) is behind its Learn more.
 */
export const lateCardNote = (t?: OnTimeWords | null): string => `Late: ${lateLimitText(t)} behind schedule.`;
/**
 * The late limit as the map's key and the stop card say it: the same words as lateLimitText, "more than 5½ min" for Atlas's window,
 * the agency's own where it publishes one ("more than 5 min", TTC). CIV-5473 (Strategy's pick, delegated by Ryan) supersedes
 * CIV-3151's "5½+ min": late is strictly more than 5½ min, so 5:30 is on time.
 */
export const lateKeyLimit = (t?: OnTimeWords | null): string => lateLimitText(t);
/**
 * CIV-3171 (Ryan, 2026-11-28, word for word): where an agency publishes its own late limit, Measurements' Late row says so instead
 * of the 30-second buffer sentence (LATE_LIMIT_LEAD), which stays for Atlas's own 5½ min. He picked "The TTC counts a vehicle as
 * late when it is more than 5 min behind schedule, and Atlas uses the same limit.", then dropped its second half: "but why do we
 * need to include the second part of that sentence". `agencyStart` is agencySentenceStart's form ("The TTC").
 */
export const lateOwnLimitSentence = (agencyStart: string, t?: OnTimeWords | null): string =>
  `${agencyStart} counts a vehicle as late when it is ${lateLimitText(t)} behind schedule.`;
/** LATE_THRESHOLD at a page's window. */
export const lateThreshold = (t?: OnTimeWords | null): string => `${lateLimitText(t)} late`;
/** An early limit under a minute in seconds ("30 s", #1765), else in minutes ("1 min"). `long`: "30 seconds", "1 minute". */
export const earlyLimitAmount = (min: number, long = false): string => {
  const abs = Math.abs(min);
  if (abs < 1) { const s = Math.round(abs * 60); return long ? countOf(s, 'second') : `${s} s`; }
  return long ? countOf(abs, 'minute') : `${halfMinText(abs)} min`;
};
/** An agency's own on-time window in Ryan's words (2026-11-24, CIV-2222: ">1 min early or >5 min late"; TTC since #1765: ">30 s early"). */
export const onTimeWindowText = (w: Pick<OnTimeWindow, 'earlyAtOrBelowMin' | 'lateAboveMin'>): string =>
  `>${earlyLimitAmount(w.earlyAtOrBelowMin)} early or >${halfMinText(w.lateAboveMin)} min late`;
/** The Late definition at a page's window: the agency's own window in Ryan's words, else Atlas's LATE_DEFINITION. */
export const lateDefinition = (t?: OnTimeWords | null): string =>
  t?.onTimeWindowPublished && t.lateAtOrAboveMin != null && t.earlyAtOrBelowMin != null
    ? onTimeWindowText({ earlyAtOrBelowMin: t.earlyAtOrBelowMin, lateAboveMin: t.lateAtOrAboveMin })
    : LATE_DEFINITION;
/** The title of every late-by-hour section and card (approved by Ryan 2026-10-17). */
export const LATE_BY_HOUR_TITLE = 'Late departures by hour';
/** The threshold in one phrase, wherever a caption or intro says how late counts as Late (approved by Ryan 2026-10-17). */
export const LATE_THRESHOLD = `${LATE_LIMIT_TEXT} late`;

/**
 * CIV-2924 (Ryan, 2026-11-27: "Ideally those would all be 1 word though", "Lateness might work", then "1"; supersedes his
 * 2026-11-25 "Schedule adherence", which superseded CIV-1602's "Delays start"): the timetable measure, its Live section and
 * Studio's one menu entry for it are one name, "Lateness". Written once, here.
 */
export const LATENESS_LABEL = 'Lateness';
/** The title of every Lateness section (was "Schedule adherence", before that "Where delays start") and the name of the stretch it marks (one name, CIV-1448). */
export const DELAY_STARTS_TITLE = LATENESS_LABEL;
/** The column and figure label for the typical minutes a stretch adds (CIV-1448; CIV-1795: "Usually", as the Live column; was "Typical added"). */
export const TYPICAL_ADDED = 'Usually adds';
/**
 * Delays start: the minutes added on the way into a stop that aren't made back over the next 3 stops, on the Live map's stop
 * and stretch cards, number first (CIV-3185, Ryan's pick A1, his example "2 min lost"; replaced CIV-1795's "Time lost: 2 min").
 */
export const TIME_LOST_WORD = 'lost';
export const timeLostLine = (min: number): string => `${minutesText(min)} ${TIME_LOST_WORD}`;
/** The name of the stretch where delay begins: the route strip's marked stretch and the Live map's measure button (CIV-2924: "Lateness"; was "Schedule adherence", before that CIV-1602's "Delays start"). */
export const DELAY_STARTS_LABEL = LATENESS_LABEL;
/** The Live map's name: its page title and the title on a saved image of it (Ryan, CIV-1602; "Live", not "Live vehicles", 2026-11-17). */
export const LIVE_MAP_TITLE = 'Live';

/**
 * The line under "Stops most often late", the same on the agency page and the route's Full analysis (CIV-1448):
 * "The 10 stops where vehicles most often leave more than 5½ min late, Oct 8–14, across every route Live covers." on the
 * agency page; "… late (stops with 30+ departures)." on a route. With no dates, the days are left out.
 */
export const lateStopsIntro = (count: number, o: { scope: 'agency' | 'route'; dates?: readonly string[]; window?: OnTimeWords | null }): string => {
  const d = o.dates ?? [];
  const days = d.length ? `, ${dateRange(d[0], d[d.length - 1])}` : '';
  return `The ${countOf(count, 'stop')} where vehicles most often leave ${lateThreshold(o.window)}${days}${o.scope === 'agency' ? ', across every route Live covers' : ` ${RANKED_STOPS_NOTE}`}.`;
};

/** Which stops a route's late-stops list ranks, after the sentence it ends. */
const RANKED_STOPS_NOTE = '(stops with 30+ departures)';
/** The route's late-stops intro when no map is shown. */
/** How the route's late-stops list is ranked when no map is shown, at the page's window (CIV-2222). */
export const stopsRankedLateText = (t?: OnTimeWords | null): string => `Stops ranked by how often vehicles leave ${lateThreshold(t)} ${RANKED_STOPS_NOTE}.`;

/** The faded-mark note under a chart, one sentence everywhere (CIV-1448): "Paler bars rest on fewer than 30 trips." */
export const fadedNoteText = (minN: number, unit: string, marks: 'bars' | 'dots' = 'bars'): string => `Paler ${marks} rest on fewer than ${minN} ${unit}.`;

/** The Late tile's caption under its percentage. */
export const LATE_TILE_CAPTION = `of trips left the end of the line ${LATE_THRESHOLD}`;
/** LATE_TILE_CAPTION at a page's window (CIV-2222). */
export const lateTileCaption = (t?: OnTimeWords | null): string => `of trips left the end of the line ${lateThreshold(t)}`;

/** The week a page's figures cover, as its subtitle opens: "Week of Oct 8–14". */
export const weekOfText = (from: string, to: string): string => `Week of ${dateRange(from, to)}`;

/** The hover line of a late-by-hour chart (approved by Ryan), by the hour trips start: "2 PM: 8 of 167 trips left the end of the line late". */
export const lateHourLine = (clock: string, late: number, total: number): string => `${clock}: ${countText(late)} of ${countText(total)} trips left the end of the line late`;

/** Late departures in an hour, from its late share and its count (the share is that count over the total). */
export const lateCount = (share: number, total: number): number => Math.round(share * total);

/** The route strip's stop hover (CIV-281, approved by Ryan): "Usually 1.7 min early · 12% late", "7% bunched · 5% too long". */
export const USUALLY_ON_TIME = 'Usually on time';
export const usuallyOffBy = (minutes: string, side: 'early' | 'late'): string => `Usually ${minutes} min ${side}`;
export const lateShareText = (pct: string): string => `${pct} late`;
export const bunchedAndLong = (bunched: string, tooLong: string): string => `${bunched} bunched · ${tooLong} too long`;


/** The week a page is compared with, after its "Week of": "compared with Oct 1–7". */
export const changesComparedWith = (from: string, to: string): string => `compared with ${dateRange(from, to)}`;

/**
 * The end of every Live page subtitle: "estimated from vehicle positions, not reported by the TTC" ("by MiWay": the agency's
 * short name, with "the" only where the CIV-1103 rule gives it, #1474 / CIV-1474).
 */
export const estimatedNote = (agencyName: string): string => `estimated from vehicle positions, not reported by ${agencyInSentence(agencyName)}`;

/**
 * A Live page subtitle (approved by Ryan): "Week of Oct 8–14, compared with Oct 1–7 · 9 TTC routes ·
 * estimated from vehicle positions, not reported by the TTC · data up to Oct 14". `middle` is the page's own count (routes or trips);
 * "compared with" only when the two weeks can be compared.
 */
export function liveSubtitle(o: { thisWeek: readonly string[]; lastWeek?: readonly string[] | null; middle: string; /** The agency's short name ("TTC", "MiWay"). */ agency: string; /** The newest day in the figures (YYYY-MM-DD): ends the line as "data up to Oct 14". */ upTo?: string | null }): string {
  const t = o.thisWeek, l = o.lastWeek;
  const week = t.length ? weekOfText(t[0], t[t.length - 1]) + (l?.length ? `, ${changesComparedWith(l[0], l[l.length - 1])}` : '') : '';
  return [week, o.middle, estimatedNote(o.agency), o.upTo ? `data up to ${dateRange(o.upTo, o.upTo)}` : ''].filter(Boolean).join(' · ');
}

/**
 * "9 TTC routes": the routes a page covers. No mode word: a streetcar timetable can run entirely as replacement buses
 * (503, 507), which the agency figures can't tell apart (Ryan, CIV-1075).
 */
export function coveredRoutesText(/** The agency's short name (useLiveAgencyName). */ agency: string, routes: ReadonlyArray<unknown>): string {
  return `${routes.length} ${agency} ${plural(routes.length, 'route')}`;
}

/** The heading at the foot of every Live page (MethodFootnote), and the name its draw error uses. */
export const METHOD_TITLE = 'How this is measured';

/** The four group labels of "How this is measured", the same on every Live page. */
export const METHOD_GROUPS = {
  numbers: 'What each number means',
  data: 'Where the data comes from',
  colours: 'How changes are coloured',
  limits: 'Limits',
} as const;

/** A Live route page with no measured day, in its subtitle where "data up to Oct 14" would be (Ryan, CIV-1795 question 4, option a). */
export const NO_DATA_YET = noDataText();
/** The method line on trips close to the late or ahead cutoff (Ryan, CIV-1795 question 12, option a; was "Near a limit"). */
export const NEAR_CUTOFF_TERM = 'Close to the cutoff';
/** The agency page's method term for its combined figures, and its glossary term (Ryan, CIV-1795 question 13, option a; was "Network figures"). */
export const AGENCY_FIGURES_TERM = 'Agency figures';

/** The recording-gaps limit, said once per page. */
export const RECORDING_GAPS = "are times our recording missed, such as when the agency’s vehicle locations stopped coming in. Trips during a gap aren’t counted, and days with gaps are left out.";

/** Run time against the timetable in whole minutes: "2 min faster than the schedule" (the tile's caption), or without the tail in a table cell. */
export const runTimeDiffText = (diffMin: number, tail = true): string => (diffMin === 0 ? 'same as the schedule' : `${Math.abs(diffMin)} min ${diffMin < 0 ? 'faster' : 'slower'}${tail ? ' than the schedule' : ''}`);

/** A run time against the schedule as a share: "7% faster", "3% slower", or "on time" when it rounds to 0% (the tile and the Routes table, CIV-945, CIV-1448). */
export function runTimeShareText(over: number): string {
  const p = Math.round(Math.abs(over) * 100);
  return p === 0 ? 'on time' : `${p}% ${over < 0 ? 'faster' : 'slower'}`;
}

/** The arrow between a share before and after (CIV-1814 item 41, Ryan: "Use the arrow, "10% → 41%""). */
export const CHANGE_ARROW = '→';
/**
 * A share before and after a stretch: "10% → 41%" (Ryan, CIV-1814 item 41; was "10% to 41%", CIV-1795 7b). Without both
 * shares (older summaries), nothing: the "+31 pt" points fallback was dropped (same pick).
 */
export const shareRiseText = (r: { value: number; fromShare?: number; toShare?: number }): string =>
  r.fromShare != null && r.toShare != null ? `${percentText(r.fromShare)} ${CHANGE_ARROW} ${percentText(r.toShare)}` : '';

/**
 * Bunching as whole percents that add up wherever a total and its two parts sit side by side (tile, route list, agency
 * table, strip): the total is rounded first, then the too-close part, and the too-far-apart part is what remains of the
 * total. Without the parts, the whole is the too-close part.
 */
export function bunchTotalParts(share: number, bunched?: number | null, gapped?: number | null): { total: number; bunched: number; tooLong: number } {
  const total = Math.round(share * 100);
  if (bunched == null || gapped == null) return { total, bunched: total, tooLong: 0 };
  const close = Math.min(total, Math.round(bunched * 100));
  return { total, bunched: close, tooLong: total - close };
}

/** Under a table whose Bunching row shows two figures: what each is, from the rules' own thresholds (Ryan's wording, 2026-11-18; CIV-1878). */
export const bunchingSplitNote = (): string =>
  `For bunching, the first figure is gaps under ${minutesText(BUNCHED_GAP_SEC / 60)} between vehicles, and the second gaps more than ${GAPPED_FACTOR === 2 ? 'twice' : `${GAPPED_FACTOR} times`} the scheduled gap.`;


/** The window event the Learn more link fires; the app opens the About panel at its Live part. */
export const OPEN_ABOUT_LIVE_EVENT = 'atlas:open-about-live';
/** CIV-2222 line B: Learn more on the no-published-window note opens E11 (Late departures) in the info panel. */
export const OPEN_LATE_LIMIT_EVENT = 'atlas:open-late-limit';
/** CIV-3478: Learn more on a diversion-held route's line opens E12 (Service change); the event's detail is the route key (LIVE_DIVERSIONS). */
export const OPEN_SERVICE_CHANGE_EVENT = 'atlas:open-service-change';

/** "14% · 8%": the two parts, adding up to the total shown anywhere else. */
export const bunchPartsText = (share: number, bunched: number, gapped: number): string => { const p = bunchTotalParts(share, bunched, gapped); return `${p.bunched}% · ${p.tooLong}%`; };

/**
 * The days left out of a figure, named: "Excluding Oct 13, 14" (same month: the month once), "Excluding Oct 30, Nov 1"
 * (across months). Null when nothing is left out, so a page shows nothing at all when every day counts.
 */
export function excludingText(dates: readonly string[]): string | null {
  const days = [...new Set(dates)].sort();
  if (!days.length) return null;
  let month = '';
  const parts = days.map(d => {
    const [m, day] = dateRange(d, d).split(' ');
    const out = m === month ? day : `${m} ${day}`;
    month = m;
    return out;
  });
  return `Excluding ${parts.join(', ')}`;
}

/** The days of an "Excluding" label without the word: "Oct 13, 14". */
const leftOutList = (dates: readonly string[]): string => (excludingText(dates) ?? '').replace(/^Excluding /, '');

/** "Dec 10", "Dec 10 and 11", "Dec 10, 11 and 12" (Editorial: "and" for two, a comma list for more). */
const andList = (parts: readonly string[]): string => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]);

/** CIV-6543 (Strategy's words): the days left out because their trips didn't match the timetable. Null when none. `record`: what the reader calls it, "schedule" on the site. */
export function notMatchedReason(dates: readonly string[], record = 'schedule'): string | null {
  const days = [...new Set(dates)].sort();
  if (!days.length) return null;
  return `These figures leave out ${andList(days.map(d => longMonthDay(d)!))}: ${plural(days.length, 'that day’s', 'those days’')} trips didn’t match the ${record} Atlas has`;
}

/**
 * The days left out and why, shown under the figures (CIV-5473: was hover text only): "Oct 11 left out because of gaps in the
 * recordings that day", "Dec 10 and 11 left out because of gaps in the recordings those days" (no first person in notices).
 * `notMatched`: the days of them that have their own reason (notMatchedReason, CIV-6543). Null when none.
 */
export function leftOutReason(dates: readonly string[], notMatched: readonly string[] = []): string | null {
  const days = [...new Set(dates)].filter(d => !notMatched.includes(d));
  const gaps = days.length ? `${andList(leftOutList(days).split(', '))} left out because of gaps in the recordings ${plural(days.length, 'that day', 'those days')}` : null;
  return [gaps, notMatchedReason(notMatched.filter(d => dates.includes(d)))].filter(Boolean).join('. ') || null;
}

/**
 * Where this week and last week are compared, the days left out in one list, this week's first (Ryan, CIV-910):
 * "Excluding Oct 11", "Excluding Oct 11 and Oct 4", "Excluding Oct 11, Oct 12 and Oct 4". Null when every day of both
 * weeks counted.
 */
export function excludingWeeksText(thisWeek: readonly string[], lastWeek: readonly string[]): string | null {
  const days = [...[...new Set(thisWeek)].sort(), ...[...new Set(lastWeek)].sort()].map(d => dateRange(d, d));
  if (!days.length) return null;
  return `Excluding ${days.length === 1 ? days[0] : `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}`}`;
}

/**
 * CIV-1828, Studio's Live page: wording pending Ryan's OK, all in one place until he approves or changes it (Studio is
 * local only). The card lines are the glossary's ("## Live" card wording, docs/GLOSSARY.md), shown on screen for the
 * first time; the pill's name is new. The list has no heading (Ryan, 2026-11-17: the menu already says "Live" and the map
 * shows the rest).
 */
export const STUDIO_LIVE_PENDING = {
  /** The measure pill: "Lateness", Studio's one entry for the timetable measure (CIV-2924, Ryan 2026-11-27, "1"; was "Falls behind"). */
  fallsBehindPill: LATENESS_LABEL,
  /** A stop pair's lines in a route's view: its time lost (timeLostLine), then the sample (CIV-1878: the manager's suggested wording, PENDING RYAN'S OK). */
  sample: (trips: number, days: number): string => `Based on ${countOf(trips, 'trip')} over ${countOf(days, 'day')}`,
  /** The collapsed list of stop pairs whose schedule allows more than vehicles need. */
  looserTitle: 'Where the schedule is looser than needed',
  looserLine: (min: number): string => `The schedule allows ${minutesText(min)} more than vehicles need`,
  /** CIV-4074 (PENDING RYAN'S OK): the Speed measure pill (each stretch coloured by vehicles' average speed). */
  speedPill: 'Speed',
  /** CIV-4074 (PENDING RYAN'S OK): a picked stretch's speed for the time of day, and its sample. */
  speedLine: (kmh: number): string => `Vehicles average ${speedText(Math.round(kmh))}`,
  speedSample: (trips: number, weekdays: number): string => `Based on ${countOf(trips, 'trip')} over ${countOf(weekdays, 'weekday')}`,
  /** CIV-4488 (Ryan, 2026-12-08, his words): every figure under a demo weekdays minimum (SPEED_DEMO_MIN_WEEKDAYS) says how many weekdays it rests on. */
  speedBasedOnWeekdays: (weekdays: number): string => `based on ${countOf(weekdays, 'weekday')}`,
  /** CIV-4074 (PENDING RYAN'S OK): the Stuck measure pill (each stretch coloured by minutes vehicles stood still between stops). */
  stuckPill: 'Stuck',
  /** CIV-4074 (PENDING RYAN'S OK): a stretch's stuck time for the time of day: minutes per trip, then the share of trips. */
  stuckLine: (minPerTrip: number): string => `Vehicles stand still ${minutesText(minPerTrip)} per trip between stops`,
  stuckShare: (share: number): string => `${percentText(share)} of trips get stuck here`,
  /** CIV-4074 (PENDING RYAN'S OK): the share of that stuck time at a red light with the stop just past it (CIV-4173's tag). */
  stuckRedLight: (share: number): string => `${percentText(share)} of it at a red light just before a stop`,
  /** CIV-4074 (PENDING RYAN'S OK): the route card's section of its slowest stretches. */
  slowestTitle: 'Slowest stretches',
  /** CIV-4234 (Ryan, 2026-12-07, picked 1): shown with every slowest-stretches list, the MCP's and Studio's, word for word. */
  slowestLineEndNote: 'Stretches at the end of a line are left out because buses wait there',
} as const;

/**
 * CIV-1878, Studio Live's at-a-glance lines (Ryan chose the mockup's words, 2026-11-19: "1"): how much data there is and
 * how departures split this week between on time and more than 5½ min late.
 */
export const STUDIO_GLANCE = {
  onTime: 'On time',
  late: LATE_THRESHOLD.charAt(0).toUpperCase() + LATE_THRESHOLD.slice(1),
  /** #1925: at the agency's own late limit where it publishes one ("More than 5 min late", TTC), as every other Late line. */
  lateAt: (t?: OnTimeWords | null): string => { const s = lateThreshold(t); return s.charAt(0).toUpperCase() + s.slice(1); },
  /** CIV-5552 (Editorial under CIV-4304): the agency card's legend, "4% late"; the limit is in the card's Late footnote once. */
  lateShort: LATE_LABEL.toLowerCase(),
} as const;

/**
 * CIV-1886 / CIV-1893: Studio Live's Settings chip, the planner's own late, early, bunched and gapped settings. Ryan approved
 * these rows word for word ("Sure for now", 2026-11-19). The standard value is shown in bold, with no "(standard)" tag. A
 * row's choices are numbers in a row, with its unit once after them.
 */
export const STUDIO_SETTINGS_TEXT = {
  chip: 'Settings',
  rows: {
    lateAfterMin: 'Counts as late after',
    earlyBeforeMin: 'Counts as early from',
    bunchedWithinMin: 'Counts as bunched under',
    gappedFactor: 'Counts as a long gap over',
  },
  units: {
    lateAfterMin: 'min',
    earlyBeforeMin: 'min ahead',
    bunchedWithinMin: 'min apart',
    gappedFactor: '× the scheduled wait',
  },
} as const;

/**
 * CIV-2021, Studio's Live route panel as one set of sections (Ryan: "a spot in this card for service right this second,
 * then a section for gapping right now"). PENDING RYAN'S WORD-FOR-WORD OK.
 */
export const STUDIO_ROUTE_PANEL_PENDING = {
  serviceTitle: 'Service now',
  gapsTitle: 'Gaps and bunching now',
  /** A direction's vehicles on the road now: "2 vehicles". */
  vehicles: (n: number): string => countOf(n, 'vehicle'),
  /** A direction's gaps now: "1 bunched, 0 long gaps". */
  gaps: (bunched: number, gapped: number): string => `${countText(bunched)} bunched, ${countOf(gapped, 'long gap')}`,
  noReading: 'No live reading for this route right now.',
  /** A reading with no vehicle of the route on the road. */
  noVehicles: 'No vehicles on this route right now.',
  /** About, Live part: bunching in plain words (replaces the two-figure note now that Studio shows one figure). */
  bunchingAbout: (): string =>
    `Bunching is the share of gaps between vehicles at a stop that were under ${minutesText(BUNCHED_GAP_SEC / 60)} (vehicles running together) or more than ${GAPPED_FACTOR === 2 ? 'twice' : `${GAPPED_FACTOR} times`} the scheduled gap (a long wait).`,
} as const;

/** "Last 17 service days, Sep 30 – Oct 16": the days a route's figures cover (the method note's own words, CIV-910). */
export const serviceDaysText = (days: number, first: string, last: string): string => `Last ${days} service days, ${dateRange(first, last)}`;

// CIV-4774: Live's labels, captions and intros, moved here from shared/noticeCopy/learnMore.ts word for word.
// CIV-1781: Live's labels, moved into noticeCopy word for word as CIV-1774 moved the rest ("Toggle light mode" now reads
// TOGGLE_DARK_MODE_LABEL, CIV-1780). FILTERS_LABEL, DAY_LABEL, MAP_COLOURS_LABEL and ROUTE_COLUMN are shared.
export const LAST_WEEK_COLUMN = 'Last week';

/** The two-stop column on the Live agency page (Ryan, CIV-1795 question 10, option a; was "Stretch"). */
export const STRETCH_COLUMN = 'Between stops';

export const ROUTES_HEADING = 'Routes';

export const DIRECTION_SHOWN_LABEL = 'Direction shown';

// CIV-5722 (Ryan, 2026-12-14: "This should be renamed to "View" then in light text like beside live here we can put the name
// of the view"): the bottom view chip reads "View", the shown view's name after it in the light count style.
export const MEASURE_LABEL = 'View';

/** The week table's screen-reader header for its measures column (Late, Trip time…); not the Views pill (CIV-3163). */
export const MEASURES_COLUMN_LABEL = 'Measure';

export const ROUTE_MENU_LABEL = 'Route';

export const NOTE_COLUMN = 'Note';

/** #1620 (CIV-5242): the Delivered share's own words (glossary definition, Live tile caption): a trip with no vehicle seen
 *  under its number isn't known not to have run, so never "ran". */
export const DELIVERED_SHARE_WORDS = 'of scheduled trips with a vehicle seen under their trip number';
// CIV-5261 (#1620): an unseen trip isn't known not to have run, so the label reads the settled share words.
export const DELIVERED_BY_DAY_LABEL = `Share ${DELIVERED_SHARE_WORDS}, day by day`;

export const STOP_COLUMN = 'Stop';

export const SCHEDULED_EVERY_COLUMN = 'Scheduled every';

export const GAPS_COLUMN = 'Gaps';

export const DEPARTURES_COLUMN = 'Departures';

export const BY_HOUR_HEADING = 'By Hour of the Day';

export const STOPS_MOST_OFTEN_LATE_LABEL = 'The stops most often late';

export const HOUR_COLUMN = 'Hour';

export const STARTS_AT_COLUMN = 'Starts at';

export const SCHEDULED_COLUMN = 'Scheduled';

export const USUALLY_COLUMN = 'Usually';

export const TRIPS_COLUMN = 'Trips';

/** A chart table's range column (the profile bars' thin line), unchanged wording moved out of ProfileBars (CIV-1986). */
export const RANGE_COLUMN = 'Most trips between';

/** A Live route page's in-depth view, linked from the Summary (CIV-1795: "Full report"; CIV-284: Explore, with the Dashboard's and Full analysis's content). */
export const LIVE_FULL_REPORT_VIEW = 'Full report';

export const LIVE_EVERY_STOP_LINK = `Every stop, in ${LIVE_FULL_REPORT_VIEW}`;

/** The Live agency page's section intros (CIV-1795; Ryan, question 11, option a). */
export const LIVE_AGENCY_ROUTES_INTRO = 'Every route Live covers, worst first.';

export const LIVE_DELAY_STARTS_INTRO = 'Routes where delay jumps between 2 stops and stays up, and the minutes it usually adds there.';

export const LIVE_BUNCHING_FORMS_INTRO = 'Routes where gaps too close together or too far apart jump between 2 stops and stay up.';

/** The Live vehicle card's delay row (Ryan, CIV-1795 question 2, option a; was "Schedule"). */
export const LIVE_STATUS_LABEL = 'Status';

// CIV-1803: the rest of Live's labels, captions and intros, moved here word for word from the Live components.
/** The week table's other column, beside LAST_WEEK_COLUMN. */
export const THIS_WEEK_COLUMN = 'This week';

/** The route pages' "Along the route" section intro. */
export const LIVE_ALONG_ROUTE_INTRO = 'Each stop is coloured twice over the whole day, by how late vehicles typically leave it and by how often the gaps between vehicles are too close or too far apart. Hover or tap a stop for its figures.';

/** The Overview's line above the direction and time-of-day pills. */
export const LIVE_DIRECTION_PICK_NOTE = 'The direction you pick changes everything below. The figures above are the whole week, both directions.';

/** The Live agency page's two stretch tables. */
export const LIVE_DELAY_STRETCHES_CAPTION = 'Stretches that add the most delay';

export const LIVE_BUNCHING_STRETCHES_CAPTION = 'Stretches where bunching rises the most';

export const INCREASE_COLUMN = 'Increase';

/** The Full report's section intros. */
export const LIVE_BUILDUP_INTRO = 'How late vehicles leave each stop along the route, and where that delay jumps and stays up.';

export const LIVE_BUNCHING_INTRO = 'How often vehicles come too close together or too far apart, stop by stop, and where that starts.';

export const LIVE_RUN_TIME_INTRO = 'How long the trip takes against the schedule, by the hour it starts, over the stops every regular trip serves, so trips that turn back early count too.';

/** The Live charts' axis titles, marks and captions. */
export const MINUTES_LATE_AXIS = 'Minutes late';

export const LIVE_BUILDUP_CHART_CAPTION = 'How late vehicles usually leave each stop. Above the line is late, below is early.';

export const SHARE_OF_GAPS_AXIS = 'Share of gaps';

export const LIVE_BUNCHING_CHART_CAPTION = 'How often vehicles arrive too close together or too far apart, at each stop.';

export const FORMS_HERE_MARK = 'Forms here';

export const BIGGEST_RISE_MARK = 'Biggest rise';

export const GAPS_THROUGH_DAY_HEADING = 'Gaps through the day';

export const EXTRA_MINUTES_AXIS = 'Extra minutes';

export const LIVE_EXTRA_WAIT_CHART_CAPTION = 'How much longer riders wait than the schedule says, at each stop.';

export const LIVE_EXTRA_WAIT_STOPS_CAPTION = 'Stops where riders wait longest compared with the schedule';

export const LIVE_LATE_STOPS_CAPTION = 'Stops ranked by the share of late departures';

/** The short list's caption, from the number of stops it lists (the dashboard's five). */
export const liveLateStopsTopCaption = (n: number): string => `The ${countWord(n)} stops with the highest share of late departures`;

export const LATE_PERCENT_LEGEND = 'Late %';

/** The Service delivered table and tile: trips that ran, by day. */
export const RAN_COLUMN = 'Ran';

export const LIVE_DELIVERED_CAPTION = `The share ${DELIVERED_SHARE_WORDS}, each day.`;

/** Live's network view: the route menu's first choice and the week table's scope. */
export const ALL_ROUTES_LABEL = 'All routes';

/** Under the Live tool's left-panel tiles; the full rule is its hover text. */
export const LIVE_NOISE_CAPTION = 'Grey = within normal day-to-day change';

/** The Live route card's "Right now" figures. */
export const RIGHT_NOW_LABEL = 'Right now';

/** CIV-2901 (mock v2, Ryan): the Right now row for vehicles not matched to one of the card's destinations, so the rows add up. */
export const LIVE_UNMATCHED_DESTINATION = 'No destination';

export const VEHICLES_LABEL = 'Vehicles';

/**
 * CIV-5473 (Ryan picked the sparkline that builds through the day, and one table only): each part of the Live route card
 * says at its right end whether it is live or recorded. The chart counts trips made, never trips scheduled.
 */
export const LIVE_CARD_TEXT = {
  tripsTitle: 'Trips made today',
  soFar: 'Live, so far',
  hourTrips: (clock: string, trips: number) => `${clock}: ${countOf(trips, 'trip')}`,
  notRecorded: (hours: string) => `Not recorded: ${hours}.`,
  onRoute: (vehicles: string) => `${vehicles} on the route`,
  now: 'Live now',
  /** A part read from past days, with the time of day it covers ("Recorded, Evening"); none for the whole day. */
  recorded: (period?: string) => (period ? `Recorded, ${period}` : 'Recorded'),
  typicalGap: 'Typical gap',
} as const;

/** The Live map's link to the agency list filtered to Live agencies, and a stop card's recent arrivals. */
export const BROWSE_LIVE_AGENCIES_LINK = 'Browse all Live agencies';

/**
 * The public Live reader's answer when it doesn't serve an agency (workers/atlas-live-read). CIV-4089 (Editorial under
 * CIV-4304, 2026-12-10): an agency on the recorder that Live never shows (Kingston, the MBTA, DRT and Brampton, kept for
 * analysis since CIV-2914) said "no cloud recording", which was false; it now says what is true.
 */
export const LIVE_READ_NOT_RECORDED = 'Live has no cloud recording for this agency.';
export const LIVE_READ_ANALYSIS_ONLY = 'This agency is recorded for analysis only and isn’t shown on Live.';

/**
 * CIV-5242 (Ryan picked 1: "Split unseen trips by hour and direction, still labelled 'not seen'"): Studio's table of the
 * week's trips with no vehicle seen, by the hour they are scheduled to start, for the direction shown. Same words as the
 * MCP's delivered.byHourDirection note; never "cancelled", "missed" or "didn't run" (glossary).
 */
export const NOT_SEEN_BY_HOUR_TEXT = {
  title: 'Trips not seen, by hour',
  /** A cell: not seen of the hour's scheduled trips that could be judged. */
  cell: (notSeen: number, trips: number) => `${countText(notSeen)} of ${countText(trips)}`,
  hourNote: 'By the hour each trip is scheduled to start. A trip after midnight counts in the day before.',
  /** CIV-5473: the card's one line under the bars; what "not seen" means is behind the card's Learn more. */
  hourShort: 'By the hour each trip is scheduled to start.',
  /** CIV-5472: what the bar strip's hours count, for its hover and table. */
  unit: 'trips',
  ariaLabel: (notSeen: number, trips: number) => `${countText(notSeen)} of ${countText(trips)} trips not seen this week, by the hour they are scheduled to start.`,
} as const;
