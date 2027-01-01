import { partWeekRowsInPeriod, partWeekRowsLeavingIn } from './partWeekRows';
import { temporaryScheduleUntil } from './feedAvailability';
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { totalDepartures } from './combinedService';
import { formatPeriodHourLong, formatPeriodRangeLong, MINUTES_PER_DAY, TIME_PERIODS, type PeriodKey } from './config';
import { ROUTE_DATA_QUALITY_WARNING } from './routeDataQuality';
import { joinList } from './overflowText';
import { ownDeparturesInPeriod } from './ownDepartures';
import { isHourInPeriod } from './rules/periods';
import {
  expiredFeedNotice, temporaryScheduleNotice, noServiceInPeriodText, listingEndedNotice, noNumberRowLabel, NO_ROUTE_SHAPE_NOTICE, periodServiceNotice,
  ROUTE_DATA_QUALITY_WARNING_MESSAGE, selectedRouteFilterNotice, selectedRouteOutsideFilterNotice, stopRunsOnlyText,
  selectedRoutePartMeetsFilterNotice, unevenServiceNotice, variantsIncludedNotice, WEEKDAY_VARIATION_NOTICE,
} from './noticeCopy';
import { partPeriodNoticeApplies, partPeriodNoticeHeadway, partPeriodOutside, periodTripRanges, refStopHourDirections, withSetOffHours, type OutsidePart } from './periodActiveRanges';
import { routePartMeetsFilter } from './routeCardTrunk';
import { buildRouteCardModel, sharedRowNumber, type RouteCardModel } from './routeCardRows';
import { buildDirectionGroups } from './routeCardDirectionGroups';
import { everyRunningDirectionHasRow } from './routeCardEmptyCard';
import { rowGivesFrequency } from './routeCardRowHelpers';

/**
 * Every notice the route card shows, decided in one place (CIV-1200). The card renders what this returns and decides
 * nothing itself. Codes are noticeCopy's (N1 … N123).
 *
 * Each notice has one place (Ryan, CIV-1202; one kind of notice, one place; docs/style/TEXT.md "Card notices"):
 * 1 under the title, what the card is (variants); 2 on the rows, anything about one direction or row; 3 below the rows,
 * the whole route in the period and the data warnings, since every Learn more is at the bottom (CIV-1142, #1838). And each fact once: a notice shows only when it says something the
 * rows don't.
 */
export type NoticePlace = 1 | 2 | 3;
export interface RouteCardNoticeInput {
  directions: ShapeProperties[];
  /** The card's rows, built once (buildRouteCardModel). */
  model: Pick<RouteCardModel, 'contract' | 'doesNotRun' | 'hasPeriodService' | 'hasPartialPeriodService' | 'activeRangeDirections' | 'rowHeadways' | 'unevenGap' | 'groups' | 'showDirectionSections' | 'hadHoursLine'>;
  /** The Night mode's card has no direction notes. */
  nightView?: boolean;
  /** The words are for a stop card (routeCardNoNumberWords): a trip's start at its terminal says nothing about when it reaches the stop. */
  forStopCard?: boolean;
  agencyFeatures?: readonly GeoJSON.Feature[];
  period: TimePeriod;
  maxHeadway: number;
  /** The route misses the map's current filter (decided by the map, as for its colour). */
  selectedRouteOutOfFilter: boolean;
  /** Night and Frequent Service ignore the period and speed filters, so no notice about them. */
  hideFilterNotices: boolean;
  /** The beta uneven-service notice (FEATURES.unevenBanner). */
  unevenEnabled: boolean;
  /** The variant family's short names, when route variants are on and the route has a family (N15). */
  variantShortNames?: string[] | null;
  agency?: {
    name?: string;
    feedReviewStatus?: string | null;
    overrideNote?: string | null;
    manualFeedSource?: boolean;
    timezone?: string | null;
  };
  /** The agency's override note when it applies to this route (N5). */
  routeOverrideNote?: string;
  routeIsStale: boolean;
  expDateStr: string;
  /** N25: the formatted date most of the agency's routes stopped being listed ('' when not). */
  listingEndedDate: string;
  listingEnded: boolean;
}

export type CardNoticeCode = 'N1' | 'N2' | 'N3' | 'N4' | 'N5' | 'N6' | 'N7' | 'N8' | 'N9' | 'N10' | 'N11' | 'N12' | 'N13' | 'N15' | 'N25' | 'N123' | 'N148';
export interface CardNotice { code: CardNoticeCode; text: string; place: NoticePlace; /** CIV-1199 case 1: N12 opens the Route rating explainer (E9). */ learnMore?: true; /** CIV-2896: the full sentence its Learn more page opens with, when the card shows a short line. */ pageText?: string; /** N9: the hours it names, for the stop card's own words (CIV-1251). */ activeRange?: string; /** N9: the trips each way inside those hours (CIV-3421), when the data has the counts. */ trips?: number; /** CIV-6220: N9's hours are the whole period, so the text is the card's no-number word and shows only on a card with no rows. */ wholePeriod?: true }
/** N4 and N5 render through their own components (they carry the agency's own wording and Learn more), so they have no text here. */
export interface CardFooterNotice { code: Exclude<CardNoticeCode, 'N8' | 'N9' | 'N10' | 'N11' | 'N12' | 'N13' | 'N15' | 'N123'>; text?: string; place: 3 }
/** A note under one direction's heading: it has no rows in the period, or only its shared section meets the filter. */
export interface CardDirectionNotice { dirId: number; kind: 'no-service'; text: string; place: 2 }

export interface RouteCardNotices {
  /** Under the title: the variants the card includes. */
  variants: CardNotice | null;
  /** Below the rows (place 3), first: why the route misses the filter. */
  filter: CardNotice | null;
  /** Below the rows (place 3): when the route runs in the period, or how uneven its gaps are. */
  period: CardNotice | null;
  /** On the rows (place 2): a direction with no service in the period, or only its shared section passing. */
  directions: CardDirectionNotice[];
  /** Data and schedule notices, and N1: below the rows (place 3), where every Learn more goes (CIV-1142, #1838). */
  footer: CardFooterNotice[];
  /** Notices left out because the rows already say it (CIV-1202, "each fact once"), with why: for counts and tests. */
  dropped: Array<{ code: CardNoticeCode; why: string }>;
}

/** Whether a row's words name its own hours ("until 9:40 PM", "from 7:12 AM"). */
const hoursText = /\b(until|from) \d/;

/** CIV-5641: the data and schedule notices under the card (N7, N6, N25, N2/N3, N4, N5, N1), in the card's order. */
function footerNotices(input: RouteCardNoticeInput): CardFooterNotice[] {
  const { directions } = input;
  // Data and schedule notices, in the card's order. Only say the map is unavailable when nothing of this route is
  // drawn: a route with one shaped direction still shows its line.
  const footer: CardFooterNotice[] = [];
  if (directions.length > 0 && directions.every(direction => direction.noRouteShape)) footer.push({ code: 'N7', text: NO_ROUTE_SHAPE_NOTICE, place: 3 });
  if (directions.some(direction => direction.routeDataQualityWarning === ROUTE_DATA_QUALITY_WARNING)) footer.push({ code: 'N6', text: ROUTE_DATA_QUALITY_WARNING_MESSAGE, place: 3 });
  // N148 (CIV-6069): an ended timetable (N2) says more, so it wins.
  const temporaryUntil = input.routeIsStale ? null : directions.map(direction => temporaryScheduleUntil(direction, input.agency)).find(until => until != null);
  if (temporaryUntil) footer.push({ code: 'N148', text: temporaryScheduleNotice('route', temporaryUntil), place: 3 });
  // N25 (CIV-1055): most of the agency's routes stopped being listed; an ended timetable (N2) says more, so it wins.
  if (input.listingEndedDate) footer.push({ code: 'N25', text: listingEndedNotice(input.listingEndedDate, input.listingEnded), place: 3 });
  if (input.routeIsStale) {
    footer.push({ code: input.agency?.manualFeedSource ? 'N3' : 'N2', text: expiredFeedNotice(input.agency?.name ?? 'This agency', input.expDateStr, input.agency?.manualFeedSource), place: 3 });
  }
  if (input.agency?.feedReviewStatus === 'review' && !input.agency.overrideNote) footer.push({ code: 'N4', place: 3 });
  if (input.agency && input.routeOverrideNote) footer.push({ code: 'N5', place: 3 });
  if (directions.some(direction => direction.weekdayTierVariation)) footer.push({ code: 'N1', text: WEEKDAY_VARIATION_NOTICE, place: 3 });
  return footer;
}

/** CIV-6822: the part-week rows with a trip in the period, one that set off earlier and still leaves stops then included. A stop's own card
 * reads the flag alone: that trip can have passed the stop already. */
const partWeekRowsRunning = (input: RouteCardNoticeInput) => (input.forStopCard ? partWeekRowsInPeriod : partWeekRowsLeavingIn)(input.directions, input.period as PeriodKey);

/** CIV-5641: the direction notes. */
function directionNoServiceNotices(input: RouteCardNoticeInput, selectedPeriod: (typeof TIME_PERIODS)[number] | undefined): CardDirectionNotice[] {
  const { model } = input;
  // Direction notes, in the card's group order: a heading with no rows in the period, and a direction whose only
  // passing part is the shared section.
  const directionNotices: CardDirectionNotice[] = [];
  for (const group of model.groups) {
    // CIV-6756: nor under a direction whose part-week row runs in the period.
    if (model.showDirectionSections && group.boundLabel && !group.hasVisibleRows && selectedPeriod && !input.nightView
      && !partWeekRowsRunning(input).some(d => d.directionId === group.dirId)) {
      directionNotices.push({ dirId: group.dirId, kind: 'no-service', text: noServiceInPeriodText(formatPeriodRangeLong(selectedPeriod.startHour, selectedPeriod.endHour)), place: 2 });
    }
  }
  return directionNotices;
}

/** CIV-5641: what the rows already say (their numbers and words), read from the rows as the card shows them. */
function rowFacts(model: RouteCardNoticeInput['model'], period: RouteCardNoticeInput['period'], maxHeadway: number) {
  const rowNumbers: number[] = [];
  const rowWords: string[] = [];
  // Whether every row names its own hours (#1226). The part-period lines also drop when one row gives their same hours
  // (CIV-1199, rowsGiveSameHours below).
  let everyRowGivesHours = true;
  // CIV-7057: a row whose count is known to be wrong says "Irregular" for now. Beside rows that give theirs it calls no line back
  // (RTC 103 Sunday 2-6 AM: "only from 5–6 AM" under "3 trips from 2–6 AM"); alone, it keeps the line.
  let anyRowGivesHours = false;
  let uncounted = false;
  let rowCount = 0;
  // Whether every row shows a number (no "Runs irregularly", no limited row).
  let everyRowNumbered = true;
  // CIV-1241 (Ryan, 2026-11-01): the rows that fall short of the filter, and whether each names its until or from time
  // from its period edge, the words the row prints (rowReadsPeriodEdge, as the stop card reads them).
  let shortRows = 0;
  let everyShortRowGivesEdge = true;
  // CIV-6775: the spans of the rows giving 1 to 3 trips, each one run of hours whatever break is inside it.
  const tripSpans: Array<[number, number]> = [];
  // The hours each row saying its trips gives them, and those where the hours are the trips' own, not the whole period.
  const tripHours: Array<Array<[number, number]>> = [];
  const knownTripHours: Array<Array<[number, number]>> = [];
  // Whether a row's words name a break of its own, and whether one has a break its one span leaves out (CIV-6925).
  let rowNamesBreak = false, rowHidesBreak = false;
  // Where a row's words name the whole period, the hours its own trips leave their last stop, which can be another stop than the line's.
  const ownTripHours: number[] = [];
  // The hours a Shared stretch line's own trips run in, and whether one gives trips whose hours aren't known.
  const stretchTripHours: Array<Array<[number, number]>> = [];
  let stretchHoursUnknown = false;
  // CIV-6855: a returned direction's "Irregular" doesn't count here: the line it would call back is read at one stop, and named hours
  // buses run past (WestCAT J weekday late: "only from 11 PM–12 AM", with a bus until 12:46 AM).
  for (const group of model.groups) {
    // CIV-1251 row 8: a Shared stretch row that gives its hours says when the shared stretch runs.
    if (group.shared) {
      const number = sharedRowNumber(group.shared);
      if (number != null) rowNumbers.push(number);
      else everyRowNumbered = false;
      const trips = group.shared.irregular?.trips;
      if (trips?.hours?.length) stretchTripHours.push(trips.hours);
      else if (trips) stretchHoursUnknown = true;
      if (group.shared.edgeText) rowWords.push(group.shared.edgeText);
      else if (!group.broughtBack) everyRowGivesHours = false;
    }
    for (const row of group.rows) {
      if (row.night) continue;
      const shown = row.display(null);
      const v = shown.value;
      if (v.headwayLabel) rowWords.push(v.headwayLabel);
      if (shown.limitedLabel) rowWords.push(shown.limitedLabel);
      if (v.tripSpan) tripSpans.push(v.tripSpan);
      if (v.tripHours && v.tripHours.length > 1) { if (v.tripSpan) rowHidesBreak = true; else rowNamesBreak = true; }
      if (v.tripHours?.length) knownTripHours.push(v.tripHours);
      else if (v.tripSpan && row.feature && period !== 'all') {
        const own = row.feature.ownDeparturesByHour ?? row.feature.departuresByHour ?? {};
        ownTripHours.push(...Object.keys(own).map(Number).filter(hour => own[hour] > 0 && isHourInPeriod(hour, period)));
      }
      const hoursRead = v.tripHours ?? (v.tripSpan && [v.tripSpan]);
      if (hoursRead) tripHours.push(hoursRead);
      rowCount++;
      if (hoursText.test(`${v.headwayLabel ?? ''} ${shown.limitedLabel ?? ''}`)) anyRowGivesHours = true;
      else if (row.setOff === 'uncounted') uncounted = true;
      else if (!group.broughtBack) everyRowGivesHours = false;
      // A row falls short when its own direction's filter value misses the filter (the route's dims every row).
      const own = period !== 'all' ? row.feature?.directionFilterHeadwayByPeriod?.[period] : undefined;
      if (typeof own === 'number' ? own > maxHeadway : v.dimmed) {
        shortRows++;
        if (!hoursText.test(v.edgeText ?? '')) everyShortRowGivesEdge = false;
      }
      if (v.rowNoRegular || v.isLimited || v.headway == null) {
        everyRowNumbered = false;
        continue;
      }
      rowNumbers.push(v.headway);
    }
    // CIV-6822: a part-week branch that says its trips gives its hours, as a row does.
    for (const { trips } of group.spanRows ?? []) {
      if (!trips) continue;
      rowWords.push(trips.words);
      if (trips.span) tripSpans.push(trips.span);
      if (trips.hours?.length) knownTripHours.push(trips.hours);
      const hoursRead = trips.hours ?? (trips.span && [trips.span]);
      if (hoursRead) tripHours.push(hoursRead);
      rowCount++;
      everyRowNumbered = false;
    }
  }
  if (uncounted && !anyRowGivesHours) everyRowGivesHours = false;
  return { rowNumbers, rowWords, rowCount, everyRowGivesHours, everyRowNumbered, shortRows, everyShortRowGivesEdge, tripSpans, tripHours, knownTripHours, rowNamesBreak, rowHidesBreak, ownTripHours, stretchTripHours, stretchHoursUnknown };
}

/** CIV-5641: the hours the route runs inside the selected period, read once for the filter line, the period line and the drops. */
interface PeriodWindow {
  selectedPeriod: (typeof TIME_PERIODS)[number] | undefined;
  periodRange: string | null;
  hasPartialPeriodService: boolean;
  allDirectionRanges: ReturnType<typeof periodTripRanges>;
  chartRanges: ReturnType<typeof periodTripRanges>;
  refDirections: ReturnType<typeof refStopHourDirections> | null;
  periodRanges: ReturnType<typeof periodTripRanges>;
  periodRangeDirections: Parameters<typeof periodTrips>[0];
  runsInPeriod: boolean;
  /** The first and last hour the chart itself reads, before any hour is added from the trip starts (CIV-7057). */
  chartRun: [number, number] | null;
  /** CIV-7057: the named hours take in buses the chart's or the reference stop's hours leave out. */
  widened: boolean;
}

/** CIV-5641: the period's hours with trips, as the chart, the reference stop and every direction read them. */
function periodWindow(input: RouteCardNoticeInput): PeriodWindow {
  const { directions, model, period } = input;
  const selectedPeriod = period !== 'all' ? TIME_PERIODS.find(p => p.key === period) : undefined;
  const periodRange = selectedPeriod ? formatPeriodRangeLong(selectedPeriod.startHour, selectedPeriod.endHour) : null;
  const hasPartialPeriodService = selectedPeriod != null && model.hasPartialPeriodService;

  // #1186: both period lines read the same window, the hours inside the period. A route runs there when one of those
  // hours has trips; "This route runs only from …" names those hours, and the "no scheduled trips" line shows only
  // when there are none (TTC 504 Sunday read both: its run from 1 AM counted the hour before the period).
  // Whether it runs reads every direction, as the period check does; the hours named are the chart's where it has some.
  const tripRangesOf = (list: Parameters<typeof periodTripRanges>[0]) => (selectedPeriod ? periodTripRanges(list, selectedPeriod.startHour, selectedPeriod.endHour) : []);
  const allDirectionRanges = tripRangesOf(directions);
  // #1343: the hours named are the chart's (#1186), except where they fill the whole period: "only from 7–11 PM" in
  // 7–11 PM says nothing. There the hours come from the reference stop, where the period decision is read (Bustang
  // South's last evening bus passes mid-route about 8:45 PM but reaches Colorado Springs at 10:20, so its chart's
  // end-of-line hours fill the evening). Those hours then differ from the chart's bars. Data without them keeps the chart's.
  const rowChartRanges = tripRangesOf(model.activeRangeDirections);
  const fillsPeriod = periodRange != null && rowChartRanges.map(([start, end]) => formatPeriodRangeLong(start, end)).join(', ') === periodRange;
  const refDirections = fillsPeriod ? refStopHourDirections(model.activeRangeDirections) : null;
  const readRanges = refDirections ? tripRangesOf(refDirections) : rowChartRanges;
  const setOff = (ranges: Array<[number, number]>) => (selectedPeriod ? withSetOffHours(ranges, directions, selectedPeriod.startHour, selectedPeriod.endHour) : ranges);
  const chartRanges = setOff(readRanges);
  // CIV-6218: a direction filled in with its own trips and hours is on the card, so the route's hours read every direction, or the line
  // contradicts it (OC Transpo 24 Saturday late: "2 trips from 11 PM–1 AM" beside "runs only from 11 PM–12 AM").
  // So is a brought-back direction (CIV-7056: exo 383 weekday midday, "no trips after 11 AM" under a line whose bus leaves at 1:04 PM).
  const filledIn = model.groups.some(group => group.filledIn || group.added);
  // CIV-6855: the buses on a Shared stretch line count too, which a row read past the stretch's end leaves out (Lévis L3 Saturday evening:
  // "runs only from 7–8 PM" under "Shared stretch: every 29 min").
  const sharedDirs = new Set(model.groups.filter(group => group.shared).map(group => group.dirId));
  const sharedHours = filledIn ? refStopHourDirections(directions.filter(d => sharedDirs.has(d.directionId ?? 0))) ?? [] : [];
  const everyDirection = [...directions, ...sharedHours];
  const namedRanges = chartRanges.length > 0 && !filledIn ? readRanges : sharedHours.length > 0 ? tripRangesOf(everyDirection) : allDirectionRanges;
  const periodRanges = setOff(namedRanges);
  const widened = chartRanges !== readRanges || periodRanges !== namedRanges;
  // CIV-4063: the trips are counted on the directions the hours came from. Hours named from every direction (the chart's
  // direction has none in the period) were counted on the chart's direction alone, found 0, and read "Runs only from 9–10 AM"
  // (Foothill 490 weekday midday, whose 9 AM trip runs the other way) instead of "1 trip from 9–10 AM".
  const periodRangeDirections = chartRanges.length > 0 && !filledIn ? (refDirections ?? model.activeRangeDirections) : everyDirection;
  // #1277: a route the filter says doesn't run (no rows) can still have trips inside the period: TTC 110 Sunday AM, first
  // trip 7:52: its directions carry AM values, but the route reads as not running. It has trips there, so it never reads "no scheduled trips".
  const runsInPeriod = (hasPartialPeriodService || (selectedPeriod != null && (model.doesNotRun || model.hadHoursLine === true))) && allDirectionRanges.length > 0;
  return { selectedPeriod, periodRange, hasPartialPeriodService, allDirectionRanges, chartRanges, refDirections, periodRanges, periodRangeDirections, runsInPeriod, chartRun: readRanges.length > 0 ? [readRanges[0][0], readRanges[readRanges.length - 1][1]] : null, widened };
}

/**
 * CIV-6892 (#2134): the hours of the period in which a trip leaves its first stop and is still running when the period ends. The rows
 * count trips at the stop the map measures, which such a trip reaches in the next period (King County Metro 56, weekday 2–6 AM: the
 * first bus leaves at 5:53), so the card said the route has no trips.
 */
function tripStartRange(directions: readonly ShapeProperties[], { startHour, endHour }: { startHour: number; endHour: number }): [number, number] | null {
  const starts = directions.flatMap(d => [[d.tripStartFirst, d.departureSpan?.first], [d.tripStartLast, d.departureSpan?.last]].flatMap(([start, passes]) => {
    if (start == null || passes == null) return [];
    // An early-morning start belongs to a period that runs past midnight (2–6 AM is hours 26–30).
    const shift = [0, MINUTES_PER_DAY].find(m => start + m >= startHour * 60 && start + m < endHour * 60);
    return shift != null && passes + shift >= endHour * 60 ? [start + shift] : [];
  }));
  if (starts.length === 0) return null;
  // A null first start means a trip leaves before the hours the data counts (TriMet 77 from 4:13 AM, beside its 5:29): in the small hours
  // no start can then be called the first, so the whole period is named, which reads as the card's word for no regular number (CIV-6220).
  const earlierUnknown = endHour > 24 && directions.some(d => d.tripStartFirst === null);
  return [earlierUnknown ? startHour : Math.floor(Math.min(...starts) / 60), endHour];
}

/** CIV-7057: whether a row's "from" or "until" time falls in the part, or, for a part said to have no trips, any direction counts a bus in it. */
function cardRunsIn({ directions, model, period, maxHeadway }: RouteCardNoticeInput, { startHour }: { startHour: number }, part: OutsidePart): boolean {
  const [from, to] = part.hours;
  // A time before the period's first hour is the next morning's (12:14 AM in 11 PM–2 AM).
  const rowRuns = rowTimesIn(rowFacts(model, period, maxHeadway).rowWords.join(' | ')).some(({ kind, hour, minute }) => {
    const at = (hour < startHour ? hour + 24 : hour) * 60 + minute;
    return part.at === 'end' ? kind === 'until' && at > from * 60 : kind === 'from' && at < to * 60;
  });
  return rowRuns || (part.service === 'none' && directions.some(d => [d.departuresByHour, d.ownDeparturesByHour]
    .some(departuresByHour => departuresByHour != null && periodTripRanges([{ departuresByHour }], from, to).length > 0)));
}

/** The times the rows name: "until 12:14 AM", "from 7:52 AM". */
const rowTimesIn = (words: string) => [...words.matchAll(/\b(from|until) (\d{1,2})(?::(\d{2}))?\s*([AP])M/g)]
  .map(m => ({ kind: m[1], hour: (Number(m[2]) % 12) + (m[4] === 'P' ? 12 : 0), minute: Number(m[3] ?? 0) }));

/** CIV-5641: the filter line, below the rows: why the route misses the filter. Also N13's run of service in the period
 * (its first and last hour) and the line itself, for "each fact once" in the drops. */
function filterNotice(input: RouteCardNoticeInput, span: PeriodWindow): { filter: CardNotice | null; partPeriodRun: [number, number] | null; swapToPartPeriod: () => CardNotice | null } {
  const { directions, model, period, maxHeadway } = input;
  const { selectedPeriod, periodRange, refDirections, runsInPeriod } = span;
  // CIV-7056: with a brought-back direction on the card, "This route runs only from …" reads both directions, not the chart's one.
  const bothShown = model.groups.some(group => group.added);
  const chartRanges = bothShown ? span.periodRanges : span.chartRanges;
  const hourDirections = bothShown ? directions : model.activeRangeDirections;
  // The filter line. #1186: a route with trips inside the period never also reads "no scheduled trips" there; the
  // period notice says when it runs.
  let filter: CardNotice | null = null;
  let partPeriodRun: [number, number] | null = null;
  let swapToPartPeriod: () => CardNotice | null = () => null;
  const sharedPassDirections = input.selectedRouteOutOfFilter ? routePartMeetsFilter(input.agencyFeatures, directions, period, maxHeadway) : [];
  if (input.selectedRouteOutOfFilter && !(model.doesNotRun && runsInPeriod)) {
    // #1186: the hours named are the chart's, inside the period (TTC 31 overnight read "runs from 1–2 AM, but not
    // throughout 2–6 AM" beside "runs only from 2–3 AM"). Never another direction's hours: with none of its own the notice
    // doesn't show (MiWay 49 weekday midday read "runs every 45 min from 9 AM–3 PM, but not throughout … 9 AM–3 PM").
    const activePeriodRangeText = joinList(chartRanges.map(([start, end]) => formatPeriodRangeLong(start, end)));
    // #995: "but not throughout the selected period" only when service really stops short of it;
    // a route running the whole period that misses the frequency filter gets the filter notice.
    const showPartPeriodNotice = selectedPeriod != null
      && partPeriodNoticeApplies(hourDirections, selectedPeriod.startHour, selectedPeriod.endHour, maxHeadway, model.contract?.filterValue);
    // N13 (Ryan): name what the rest of the period has, from the card's own hourly data. CIV-1069: the notice names
    // the rows' own value (the slowest row), not the route's filter value; CIV-975's rule still checks it against every row.
    // #1343: the reference stop's hours carry no hourly headways to split the period by; the notice names them alone.
    const outside = selectedPeriod && !refDirections ? partPeriodOutside(hourDirections, selectedPeriod.startHour, selectedPeriod.endHour) : null;
    // CIV-7057: no second sentence about a part of the day a row or a bus on the card is in: "only from …" is enough by itself.
    const split = outside && selectedPeriod && !span.widened ? { ...outside, parts: outside.parts.filter(part => !cardRunsIn(input, selectedPeriod, part)) } : null;
    partPeriodRun = split ? split.active : chartRanges.length > 0 ? [chartRanges[0][0], chartRanges[chartRanges.length - 1][1]] : null;
    const partPeriodLine = (): CardNotice | null => {
      // CIV-1251: "only from 3–7 PM" would name the whole period (OC Transpo 226 PM: one direction has no trips); the
      // direction's own "No trips from 3–7 PM" says why the route misses the filter.
      if (!selectedPeriod || !activePeriodRangeText || (activePeriodRangeText === periodRange && !split?.parts.length)) return null;
      const rowHeadways = model.rowHeadways;
      return {
        code: 'N13',
        place: 3,
        text: selectedRouteFilterNotice({
          headway: partPeriodNoticeHeadway(rowHeadways.length > 0 ? Math.max(...rowHeadways) : null, rowHeadways),
          ...(split
            ? {
              activeRange: formatPeriodRangeLong(split.active[0], split.active[1]),
              outside: split.parts.map(part => (part.at === 'start'
                ? { service: part.service, range: formatPeriodRangeLong(part.hours[0], part.hours[1]) }
                : { service: part.service, after: formatPeriodHourLong(part.hours[0]) })),
            }
            : { activeRange: activePeriodRangeText }),
          periodRange: formatPeriodRangeLong(selectedPeriod.startHour, selectedPeriod.endHour),
        }),
      };
    };
    swapToPartPeriod = partPeriodLine;
    if (model.doesNotRun) {
      filter = { code: 'N11', text: selectedRouteOutsideFilterNotice(Infinity, periodRange), place: 3 };
    } else if (selectedPeriod && activePeriodRangeText && activePeriodRangeText !== periodRange && showPartPeriodNotice) {
      filter = partPeriodLine();
    } else if (sharedPassDirections.length > 0) {
      // CIV-514: part of the route qualifies, as the map's shared-stretch overlay shows. CIV-1251: one line, naming the
      // direction when only one is like this (the direction note it replaces is gone).
      const only = sharedPassDirections.length === 1 && model.showDirectionSections && model.groups.length > 1
        ? model.groups.find(group => group.dirId === sharedPassDirections[0])?.boundLabel
        : undefined;
      filter = { code: 'N123', text: selectedRoutePartMeetsFilterNotice(maxHeadway, periodRange, only), place: 3 };
    } else if (maxHeadway !== Infinity || !model.groups.some(g => g.readsEdge)) {
      // CIV-6855: "no trips" is never said below a row that names the buses.
      filter = { code: maxHeadway === Infinity ? 'N11' : 'N12', text: selectedRouteOutsideFilterNotice(maxHeadway, periodRange), place: 3 };
    }
  }
  return { filter, partPeriodRun, swapToPartPeriod };
}

/** CIV-5641: the period line, under the rows: when the route runs in the period, else how uneven its gaps are. */
function periodNotice(input: RouteCardNoticeInput, span: PeriodWindow): CardNotice | null {
  const { model } = input;
  const { selectedPeriod, periodRange, refDirections, periodRanges, periodRangeDirections, runsInPeriod } = span;
  // When the route has no trips in the period, the out-of-filter line already says so: the period line would repeat it.
  const noTripsLineShown = input.selectedRouteOutOfFilter && model.doesNotRun && !runsInPeriod;
  let notice: CardNotice | null = null;
  // #1277: a route with no rows (doesNotRun) but trips in the period gets the period line, even when a direction has a period value.
  if (!input.hideFilterNotices && selectedPeriod && (!model.hasPeriodService || ((model.doesNotRun || model.hadHoursLine) && runsInPeriod)) && !noTripsLineShown) {
    // CIV-1251 (Ryan, 2026-11-15): several runs join with "and": "only from 9–10 AM and 2–3 PM".
    const activeRange = joinList(periodRanges.map(([start, end]) => formatPeriodRangeLong(start, end)));
    notice = {
      code: runsInPeriod ? 'N9' : 'N8',
      place: 3,
      text: periodServiceNotice(periodRange!, runsInPeriod, activeRange),
      ...(runsInPeriod ? { activeRange: activeRange || periodRange! } : {}),
      ...(runsInPeriod ? periodTrips(periodRangeDirections, refDirections, model.activeRangeDirections, periodRanges) : {}),
    };
  } else if (!input.hideFilterNotices && selectedPeriod && model.hasPeriodService) {
    // Only primary patterns per direction drive the uneven notice (#381); the model reads them.
    const unevenGap = input.unevenEnabled ? model.unevenGap() : 0;
    if (unevenGap > 0) notice = { code: 'N10', text: unevenServiceNotice(unevenGap), place: 3 };
  }
  return notice;
}

/** CIV-5641: the notice under the title, the variants the card includes (N15). */
function variantsNotice(input: RouteCardNoticeInput): CardNotice | null {
  return input.variantShortNames?.length ? { code: 'N15', text: variantsIncludedNotice(input.variantShortNames.join(', ')), place: 1 } : null;
}

/**
 * CIV-5641: "each fact once" (CIV-1202): drops the filter and period lines the rows already say, and swaps N12 for the
 * part-period line where that says why. Returns the lines that remain and what was dropped, with why.
 */
function dropRepeatedNotices(
  input: RouteCardNoticeInput,
  span: PeriodWindow,
  found: { filter: CardNotice | null; periodNotice: CardNotice | null; partPeriodRun: [number, number] | null; swapToPartPeriod: () => CardNotice | null },
): { filter: CardNotice | null; periodNotice: CardNotice | null; dropped: RouteCardNotices['dropped'] } {
  const { directions, model, period, maxHeadway } = input;
  const { selectedPeriod, periodRange, periodRanges, allDirectionRanges } = span;
  const { partPeriodRun, swapToPartPeriod } = found;
  let { filter, periodNotice: periodLine } = found;

  // Each fact once (CIV-1202): what the rows already say, read from the rows as the card shows them.
  const { rowNumbers, rowWords, rowCount, everyRowGivesHours, everyRowNumbered, shortRows, everyShortRowGivesEdge, tripSpans, tripHours, knownTripHours, rowNamesBreak, rowHidesBreak, ownTripHours, stretchTripHours, stretchHoursUnknown } = rowFacts(model, period, maxHeadway);
  const words = rowWords.join(' | ');
  const rowGivesHours = hoursText.test(words);
  // The gaps the rows name: "with a 32 min gap", "longest gap 32 min", and a range's top ("every 25–30 min").
  const rowGaps = [...words.matchAll(/(\d+) min gap|longest gap (\d+) min|\u2013(\d+) min/g)].map(m => Number(m[1] ?? m[2] ?? m[3]));
  const rowsGiveHours = rowCount > 0 && everyRowGivesHours;
  // CIV-1199 (Ryan, 2026-11-14): a row gives the same hours as a line naming the run [start, end) when, for each edge of
  // the run inside the period, a row's "from" time falls in its first hour or a row's "until" time in its last
  // (AC Transit 70 AM: "every 30 min from 7:14 AM" beside "runs only from 7–9 AM, no trips from 6–7 AM").
  const rowTimes = rowTimesIn(words);
  // A row of trips names its hours as a range ("2 trips from 7–9 AM", "1 trip from 11 AM–1 PM"): its first hour, and the end of its last.
  for (const m of model.hadHoursLine ? words.replace(/[\u00a0\u202f\u2060]/g, ' ').matchAll(/\bfrom (\d{1,2})(?: ([AP])M)? ?\u2013 ?(\d{1,2}) ([AP])M/g) : []) {
    const at = (hour: string, half: string) => (Number(hour) % 12) + (half === 'P' ? 12 : 0);
    rowTimes.push({ kind: 'from', hour: at(m[1], m[2] ?? m[4]), minute: 0 }, { kind: 'until', hour: at(m[3], m[4]), minute: 0 });
  }
  const rowsGiveSameHours = (run: [number, number] | null): boolean => {
    if (!run || !selectedPeriod) return false;
    const [start, end] = run;
    const edges = [
      start > selectedPeriod.startHour ? rowTimes.some(t => t.kind === 'from' && t.hour === start % 24) : null,
      end < selectedPeriod.endHour ? rowTimes.some(t => t.kind === 'until' && (t.hour === (end - 1) % 24 || (t.hour === end % 24 && t.minute === 0))) : null,
    ].filter((edge): edge is boolean => edge != null);
    return edges.length > 0 && edges.every(Boolean);
  };
  const dropped: RouteCardNotices['dropped'] = [];
  const drop = (notice: CardNotice | null, why: string): null => {
    if (notice) dropped.push({ code: notice.code, why });
    return null;
  };

  // CIV-4820: a row whose whole service is one trip on a partial-weekday day has trips in the period (Calgary 699 toward School
  // Service, one 7:36 AM trip) but no figure, so the card's other rows leave it reading "no trips". It runs: the period line
  // says when and how many, in the stop card's own words (stopRunsOnlyText, CIV-3966), and the no-trips line goes.
  // CIV-6756 (Atlas-Internal#2020): both no-trips lines, the filter's (N11) and the period's (N8). A part-week row of 2 or more
  // trips has no trips by hour, only which periods it runs in (Comox Valley 14, Tuesdays and Thursdays: 3 midday trips read "no
  // trips from 9 AM–3 PM"). Where any such row runs, no hours are named, since they'd leave its trips out: the period line names
  // the whole period, which reads as the card's word for no regular number (CIV-6220).
  // CIV-6822: so does one whose trip set off earlier (SEPTA 409's 2:44 PM trip: "no trips from 3–7 PM" stood beside its "Irregular" row).
  const partWeek = selectedPeriod ? partWeekRowsRunning(input) : [];
  // CIV-7057: nothing to replace where a row gives a wait: West Kootenay 2 weekday afternoon named its part-week trip's hour alone, "only
  // from 3–4 PM", under "every 30 min until 5:57 PM".
  if (filter?.code === 'N11' && partWeek.length > 0 && model.groups.some(g => g.shared != null || g.rows.some(rowGivesFrequency))) filter = drop(filter, 'a row on the card has buses');
  // CIV-6775: a direction that runs with no hours in the data has no row, so rows giving their own hours don't speak for it: its line stays.
  const runsWithNoRow = partWeek.some(d => model.groups.some(g => g.dirId === d.directionId && !g.hasVisibleRows)
    && !(ownDeparturesInPeriod((d.departuresByHour ?? {}) as Record<string, number>, period as PeriodKey) > 0));
  // CIV-6775: a line naming a break inside a trips row's one span stays: "3 trips from 3–7 PM" doesn't say no bus runs from 4–5 PM
  // (Space Coast 8, weekday PM peak: 3–4 PM and 5–7 PM). So does one naming a run of hours no trips row reaches (LANTA 218,
  // Saturday midday: 9–10 AM, with both rows from 11 AM). It goes where a row's words name the same runs.
  const busOutside = (ranges: ReadonlyArray<readonly [number, number]>): boolean => period !== 'all' && directions.some(d => [d.departuresByHour, d.ownDeparturesByHour].some(byHour => Object.entries(byHour ?? {})
    .some(([hour, n]) => Number(n) > 0 && isHourInPeriod(Number(hour), period) && !ranges.some(([from, to]) => Number(hour) >= from && Number(hour) < to)))
    // One of a kind counts at every stop it leaves: the hourly counts hold only its first stop (PVTA WS, Saturday midday: 12:03 PM at Ware Walmart).
    || Object.values((d.stopLoneDepartures ?? {}) as Record<string, number[]>).flat().some(m => isHourInPeriod(Math.floor(m / 60), period) && !ranges.some(([from, to]) => m >= from * 60 && m < to * 60)));
  const namesHiddenBreak = (ranges: ReadonlyArray<readonly [number, number]>): boolean =>
    !words.includes(joinList(ranges.map(([start, end]) => formatPeriodRangeLong(start, end))))
    // A row that names a break of its own tells the reader there is one (PVTA WS, weekday midday).
    && !rowNamesBreak
    // One whose span leaves its break out doesn't, so the line says it, unless a bus is counted somewhere on the route in an hour the line
    // leaves out (PVTA WS: 12 PM the other way).
    && !(rowHidesBreak && busOutside(ranges))
    && (ranges.slice(1).some(([next], i) => tripSpans.some(([start, end]) => start < ranges[i][1] && end > next))
      || (ranges.length > 1 && tripSpans.length > 0 && tripHours.length === rowCount
        && ranges.some(([from, to]) => !tripHours.flat().some(([start, end]) => start < to && end > from))));
  // Strategy, 2026-12-23: the line goes where a row's trips start or end in an hour it says has no bus, since the two are read at
  // different stops (Sunshine Bus, weekday AM peak: "1 trip from 7–8 AM" over "only from 6–7 AM and 8–9 AM").
  // So does one naming no hour within an hour of a row's own trip (MVTA 477, weekday midday: a trip at 9 AM over "only from 12–1 PM and 2–3 PM").
  // A Shared stretch line's trips are held to the same (BC Ferries Southern Gulf Islands, Saturday AM peak), and one whose trips are counted at
  // another stop than the line's, where a bus the line leaves out leaves, never has the line under it (NJ Transit 195, weekday evening).
  const contradictsRow = (ranges: ReadonlyArray<readonly [number, number]>): boolean => ranges.length > 0 && (stretchHoursUnknown || [...knownTripHours, ...stretchTripHours].some(hours =>
    [hours[0][0], hours[hours.length - 1][1] - 1].some(hour => !ranges.some(([from, to]) => hour >= from && hour < to)))
    || ownTripHours.some(hour => !ranges.some(([from, to]) => hour >= from - 1 && hour <= to)));
  const noTripsLine = periodLine?.code === 'N8' || (filter?.code === 'N11' && periodLine == null);
  if (noTripsLine && selectedPeriod && partWeek.length > 0 && !input.hideFilterNotices) {
    const hoursKnown = partWeek.every(d => ownDeparturesInPeriod((d.departuresByHour ?? {}) as Record<string, number>, period as PeriodKey) > 0);
    const ranges = hoursKnown ? periodTripRanges(partWeek, selectedPeriod.startHour, selectedPeriod.endHour) : [];
    const why = 'a part-week row runs in the period; the period line says when';
    if (periodLine?.code === 'N8') periodLine = drop(periodLine, why);
    if (filter?.code === 'N11') filter = drop(filter, why);
    if (ranges.length > 0) {
      const activeRange = joinList(ranges.map(([start, end]) => formatPeriodRangeLong(start, end)));
      const trips = Math.max(...partWeek.map(d => ownDeparturesInPeriod(d.departuresByHour as Record<string, number>, period as PeriodKey)));
      periodLine = { code: 'N9', place: 3, text: periodServiceNotice(periodRange!, true, activeRange), activeRange, trips };
    } else {
      periodLine = { code: 'N9', place: 3, text: '', activeRange: periodRange! };
    }
  } else if (noTripsLine && selectedPeriod && !input.hideFilterNotices && !input.forStopCard && allDirectionRanges.length === 0) {
    const started = tripStartRange(directions, selectedPeriod);
    if (started) {
      const why = 'a trip starts in the period; the period line says when';
      if (periodLine?.code === 'N8') periodLine = drop(periodLine, why);
      if (filter?.code === 'N11') filter = drop(filter, why);
      const activeRange = formatPeriodRangeLong(started[0], started[1]);
      periodLine = { code: 'N9', place: 3, text: periodServiceNotice(periodRange!, true, activeRange), activeRange };
    }
  }

  if (periodLine?.code === 'N10') {
    const gap = model.unevenGap();
    // A row naming a smaller gap doesn't say this one (CTA 74 overnight: rows name 24–25 min, the route's gap is 116).
    if (rowGaps.some(g => g >= gap)) periodLine = drop(periodLine, 'a row names that gap or a longer one');
    else if (rowNumbers.length > 0 && gap <= Math.max(...rowNumbers)) periodLine = drop(periodLine, "the gap isn't longer than a row's wait");
    else if (rowGivesHours) periodLine = drop(periodLine, 'a row gives its hours, so the route does not run all period');
  }
  const periodBreak = namesHiddenBreak(periodRanges);
  // #1226: every row giving its hours already says what the line says (CIV-1251 row 8: nothing below the rows).
  if (periodLine?.code === 'N9' && rowsGiveHours && !runsWithNoRow && !periodBreak && !model.hadHoursLine) periodLine = drop(periodLine, 'every row gives its hours');
  // CIV-1199 (audit proposal, approved): N9 drops entirely when a row already gives its hours (CTA 82 Sunday late); a row
  // showing only a number keeps the line (CTA X4 AM: the number says how often, not when).
  const periodRun: [number, number] | null = periodRanges.length > 0 ? [periodRanges[0][0], periodRanges[periodRanges.length - 1][1]] : null;
  // CIV-6855 (Strategy): on a card whose rows were read from the list's figure, it drops only when every direction with buses to board
  // has a row too (TTC 320 late has none northbound). All of the period isn't a part of it to name.
  const rowsCoverRoute = !model.hadHoursLine || everyRunningDirectionHasRow(directions, model.groups, period);
  if (periodLine?.code === 'N9' && model.hadHoursLine && periodLine.activeRange === periodRange) periodLine = drop(periodLine, 'the hours are the whole period');
  // Nor does it stay where a bus leaves in the period outside its hours (CATS 3 Sunday AM: "only from 7–9 AM", with one outbound at 6:26).
  const startsOutside = model.hadHoursLine && selectedPeriod && periodRun && directions.some(d => [d.tripStartFirst, d.tripStartLast].some(at => at != null
    && at >= selectedPeriod.startHour * 60 && at < selectedPeriod.endHour * 60 && (at < periodRun[0] * 60 || at >= periodRun[1] * 60)));
  if (periodLine?.code === 'N9' && startsOutside) periodLine = drop(periodLine, 'a bus leaves outside those hours');
  if (periodLine?.code === 'N9' && rowsCoverRoute && !runsWithNoRow && !periodBreak && rowsGiveSameHours(periodRun)) periodLine = drop(periodLine, 'a row gives the same hours');
  if (periodLine?.code === 'N9' && contradictsRow(periodRanges)) periodLine = drop(periodLine, "a row's trips are in hours it leaves out");
  const filterBreak = namesHiddenBreak(span.chartRanges);
  if (filter?.code === 'N13' && rowsGiveHours && !filterBreak) filter = drop(filter, 'every row gives its hours');
  // CIV-7057: an hour added from the trip starts doesn't bring back a line a row already covers (Bee-Line 15 weekday afternoon).
  if (filter?.code === 'N13' && !filterBreak && (rowsGiveSameHours(partPeriodRun) || rowsGiveSameHours(span.chartRun))) filter = drop(filter, 'a row gives the same hours');
  if (filter?.code === 'N13' && contradictsRow(span.chartRanges)) filter = drop(filter, "a row's trips are in hours it leaves out");
  // #1225: the period line and the filter line can be the same sentence ("no scheduled trips from 6–9 AM").
  // CIV-1251: N13 names the same hours as N9 ("This route runs every 20 min, only from 11 PM–12 AM. …") and adds the rest
  // of the period, so N9 beside it says the same thing again. Read after N13's own drops, so the hours always show once.
  const sameRun = periodLine?.code === 'N9' && filter?.code === 'N13' && filter.text.includes(periodLine.text.replace(/^This route runs /, ''));
  if (periodLine && filter && (periodLine.text === filter.text || sameRun)) periodLine = drop(periodLine, 'the filter line says the same');
  // CIV-1241 (Ryan, 2026-11-01): "Only part of this route runs every 60 minutes or better" says what a falling-short row's
  // "every 30 min until 9:18 PM" already does (OC Transpo 11 evening, CIV-1241 crops). It stays while any falling-short row has no such time.
  if (filter?.code === 'N123' && shortRows > 0 && everyShortRowGivesEdge) filter = drop(filter, 'every row that falls short gives its until or from time');
  // #2194: with no frequency filter the out-of-filter line is "This route has no trips from …", which is wrong beside the
  // period line saying when it does run in the period (a route with trips in only part of it: Caltrain Express, CARTA XP1).
  if (filter?.code === 'N11' && periodLine?.code === 'N9') filter = drop(filter, 'the period line says when it runs');
  // #1552: "This route has no trips" is only true when the card's own directions have none in the period. The map's
  // out-of-filter flag reads the clicked route id alone, while the card reads every route id of the line: MTD 130 Silver
  // weekday Late read "This route has no trips from 11 PM–2 AM" under rows every 20 and 40 min, because its SILVER EVENING
  // id ends at 11:42 PM and the 9 trips to 2:46 AM run as SILVER LATE NIGHT.
  // CIV-7057: "no trips" is never said under a row that gives a wait or counts trips (MBTA 201 weekday late: "every 30 min until 12:37 AM").
  if (model.groups.some(g => g.shared != null || g.rows.some(row => rowGivesFrequency(row) || /^\d/.test(row.display(null).limitedLabel ?? '')))) {
    if (periodLine?.code === 'N8') periodLine = drop(periodLine, 'a row on the card has buses');
    if (filter?.code === 'N11') filter = drop(filter, 'a row on the card has buses');
  }
  if (filter?.code === 'N11' && allDirectionRanges.length > 0) filter = drop(filter, "the card's directions have trips in the period");
  if (filter?.code === 'N12') {
    // The rows or the period line already say why the route misses the filter.
    if (periodLine && (periodLine.code === 'N8' || periodLine.code === 'N9')) filter = drop(filter, 'the period line says when it runs');
    else if (rowNumbers.length > 0 && rowNumbers.every(h => h > maxHeadway)) filter = drop(filter, 'every row shows a longer wait');
    // #1227: rows that read every 15 beside "doesn't meet the 15-minute filter". Every direction must pass the filter, so
    // the gap line, or one row naming its gap or hours, says why.
    else if (periodLine?.code === 'N10') filter = drop(filter, 'the gap line says why');
    else if (rowGaps.some(g => g > maxHeadway)) filter = drop(filter, "a row's gap is longer than the filter");
    else if (rowGivesHours) filter = drop(filter, 'a row gives its hours');
    // CIV-1199 (Ryan, 2026-11-14, question 2): every row meets the filter, but the route doesn't run all period at it
    // (OC Transpo 6 and AC Transit 1T at ≤15): the existing part-period line says when it runs, the real reason.
    else if (everyRowNumbered && rowNumbers.length > 0 && rowNumbers.every(h => h <= maxHeadway)) {
      const swapped = swapToPartPeriod();
      if (swapped) {
        dropped.push({ code: 'N12', why: 'every row meets the filter; the part-period line says when it runs' });
        filter = swapped;
      } else {
        // CIV-1199 case 1: every row meets the filter and the route runs all period, so a part of it (a stretch or branch
        // the rows don't show) runs less often: N12 stays, with a Learn more to the Route rating explainer (E9).
        filter = { ...filter, learnMore: true, pageText: selectedRouteOutsideFilterNotice(maxHeadway, periodRange) };
      }
    }
  }

  // CIV-7057: where the added hours fill the period, rows with numbers say it already.
  if (periodLine?.code === 'N9' && span.widened && periodLine.activeRange === periodRange && rowNumbers.length > 0) periodLine = drop(periodLine, 'buses set off all through the period');

  // CIV-6220 (#1885): "runs only from 11 PM–2 AM" on 11 PM–2 AM says the route runs at no other time (New York's M runs from 5 AM). The
  // sentence stays for hours that are part of the period (Ryan, CIV-3421); for all of it, the card gives its word for no regular number.
  if (periodLine?.code === 'N9' && periodLine.activeRange === periodRange) periodLine = { ...periodLine, text: noNumberRowLabel({ nightView: input.nightView }), wholePeriod: true };

  return { filter, periodNotice: periodLine, dropped };
}

export function routeCardNotices(input: RouteCardNoticeInput): RouteCardNotices {
  const span = periodWindow(input);
  const { filter: filterLine, partPeriodRun, swapToPartPeriod } = filterNotice(input, span);
  const { filter, periodNotice: periodLine, dropped } = dropRepeatedNotices(input, span, { filter: filterLine, periodNotice: periodNotice(input, span), partPeriodRun, swapToPartPeriod });
  return {
    variants: variantsNotice(input),
    directions: directionNoServiceNotices(input, span.selectedPeriod),
    filter,
    period: periodLine,
    footer: footerNotices(input),
    dropped,
  };
}

/**
 * #1278: the route card's own words for a period in which the route has trips but shows no number: its period line
 * (the stop card's "Runs only from 7–9 AM", CIV-1251) or, without one and
 * where every row reads it, the rows' label ("Irregular"). Null when the card shows a number or neither. The stop
 * card lists such a route with these words, so the two cards agree. `features` are the route's for the day, as the card's.
 */
/**
 * CIV-3421: the trips inside the named hours, the busier direction's (a stop sees one direction's trips, never both
 * added). Empty on data without the departure counts.
 */
function tripsField(directions: readonly { departuresByHour?: Record<number, number> }[], ranges: readonly (readonly [number, number])[]): { trips?: number } {
  if (directions.length === 0 || !directions.every(d => d.departuresByHour)) return {};
  const hours = ranges.flatMap(([start, end]) => Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i));
  const each = directions.map(d => totalDepartures(hours.map(h => d.departuresByHour![h])));
  const trips = Math.max(...each);
  return trips > 0 ? { trips } : {};
}

/**
 * CIV-4088 (#2180): the trips for "N trips from X", counted on the directions the hours came from (CIV-4063), else at the
 * reference stop. An hour can be named from a wait alone (hourHasService: the wait before the next trip), with no trip of
 * the row's own in it: AC Transit 655 weekday AM peak names 8–9 AM from the wait before its 9 AM end-of-line trips, and
 * read "Runs only from 8–9 AM" although the reference stop sees 2 trips at 8. There the reference stop's count is used.
 */
function periodTrips(
  directions: readonly { departuresByHour?: Record<number, number> }[],
  refDirections: readonly unknown[] | null,
  rowDirections: readonly ShapeProperties[],
  ranges: readonly (readonly [number, number])[],
): { trips?: number } {
  const own = tripsField(directions, ranges);
  if (own.trips != null || refDirections) return own;
  return tripsField(refStopHourDirections(rowDirections) ?? [], ranges);
}

export function routeCardNoNumberWords(features: readonly ShapeProperties[], period: TimePeriod): string | null {
  if (period === 'all' || features.length === 0) return null;
  // CIV-6775: without the rows' own trip words, which drop the period line this reads ("3 trips from 7–9 AM" went to "Irregular").
  const directions = features.map(d => ({ ...d, withoutTripWords: true as const }));
  const route = { routeShortName: directions[0].routeShortName ?? null, routeLongName: directions[0].routeLongName ?? null, directions };
  const model = buildRouteCardModel({
    ...route, directionGroups: buildDirectionGroups(route, period, undefined, undefined, true), agencyFeatures: undefined,
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    // CIV-995 (b): each row's own trips, so this stays as before the card read its stretches.
    stretchValues: false,
  });
  const rows = model.groups.flatMap(group => group.rows.filter(row => !row.night).map(row => row.display(null).value));
  if (model.groups.some(group => group.shared) || rows.some(value => !value.rowNoRegular)) return null;
  // The card's period line says when the route runs (#1277; TTC 72 weekday overnight beside its "irregularly" rows);
  // without one, the rows' label.
  const notices = routeCardNotices({
    directions, model, period, maxHeadway: Infinity, selectedRouteOutOfFilter: model.doesNotRun, hideFilterNotices: false,
    unevenEnabled: false, routeIsStale: false, expDateStr: '', listingEndedDate: '', listingEnded: false, forStopCard: true,
  });
  // CIV-6756: the whole period with no trips counted gives no hours to name, so the row reads the card's word.
  if (notices.period?.wholePeriod && notices.period.trips == null) return notices.period.text;
  if (notices.period?.code === 'N9') return stopRunsOnlyText(notices.period.activeRange!, notices.period.trips);
  return rows.length > 0 ? model.noRegularLabel : null;
}
