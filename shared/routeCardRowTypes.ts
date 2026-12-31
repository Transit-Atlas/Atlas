import type { HoveredBranch, ShapeProperties, TimePeriod } from './cardTypes';
import type { TripWords } from './keptRowWords';
import { type RouteCardRowValue } from './routeCardRowValue';
import { type RouteContract } from './stretchCard';
import type { RouteCardDirectionGroup } from './routeCardDirectionGroups';
import { type NightServiceFrequency } from './nightService';

/**
 * The route card's rows, built once (CIV-987). Every part of the card (rows, Shared stretch / Combined row, hover and the
 * map highlight, the hour chart's groups, notices, the issue report) reads this model instead of re-reading the
 * direction groups its own way. Each row has a stable id. Building it changes nothing on screen: the card it renders is
 * the same markup as before, checked against a full-card dump of 12 agencies.
 */

/** The last two words held together, so a wrapped value never leaves one word alone on its line (Compare, CIV-844). */
export function keepLastWordsTogether(text: string): string {
  return text.replace(/ (\S+)$/, ' $1');
}

export interface CardRow {
  /** Stable within the card: direction, place among its rows, destination and pattern. */
  id: string;
  dirId: number;
  feature: ShapeProperties;
  /** CIV-6940: the data's line the row was read from, where `feature` carries the name of where its buses really go. */
  line?: ShapeProperties;
  /** The destination text on the row (with its origin when two rows share a destination). */
  label: string;
  /** CIV-6218: its trips run under another sign than its destination, so nothing that lists the row names the destination. */
  unnamed?: true;
  /** What hovering the row sends (none for a row without a destination). */
  hover: HoveredBranch | null;
  /** CIV-3805: the label naming only the origin, and the destination words it leaves out; used only under a row naming that destination. */
  originOnly?: { label: string; destination: string };
  /** The Night mode's grade (CIV-934): 30, 60, or none. */
  night?: { grade: NightServiceFrequency | null; partOfRoute: boolean };
  /** A branch piece with no line of its own in the feed's data for the period: `feature` is the direction's main line under the piece's name, so its trips aren't this row's. */
  borrowedFeature?: true;
  /** CIV-7057: the row counts the buses that set off, none of which passes the card's stop, so its words aren't read again from that stop. */
  setOff?: true | 'uncounted';
  /** CIV-7057: a direction's start or end, on a card or direction with no other line (edgeCardGroup); its data may hold no figure for any hour, so a hovered one reads that hour's part of the day. */
  edgeAdded?: true;
  /** The daytime row's number, words, colour and layout, for the chart hour under the pointer (null: none). */
  display: (hoveredHour: number | null) => CardRowDisplay;
}

export interface CardRowDisplay {
  value: RouteCardRowValue;
  limitedLabel?: string;
  singleLine: boolean;
  valueEnd: boolean;
  /** CIV-2909: the number is a branch piece's own reading, which a piece gets only under rule D (3 or more evenly spaced trips). */
  pieceNumber?: true;
}

export interface CardSpanRow {
  label: string;
  /** The one span branch the row stands for (none on the row naming several). */
  feature?: ShapeProperties;
  hover: HoveredBranch | null;
  /** CIV-6822: a part-week branch's 1 to 3 trips and their hours, in place of the no-number word (spanRowTrips). */
  trips?: TripWords;
}

/** What the Shared stretch line shows: a figure and its dot, or words with no figure. */
export interface CardSharedFigure {
  headway?: number;
  trunkHeadway?: number;
  headwayLabel?: string;
  /** The dot's figure where it isn't the shown one. */
  colorHeadway?: number;
  limited?: true;
  limitedLabel?: string;
  /** CIV-6523: the clock minutes in `headwayLabel` that Atlas worked out. */
  estimated?: readonly number[];
}

/** CIV-6775: the runs of hours a Shared stretch line's trips are in; none where they aren't known. */
export interface StretchTripHours { hours?: Array<[number, number]> }

export interface CardSharedRow {
  label: string;
  headway: number;
  /** CIV-1251 row 8: the shared stretch's own late start or early end ("every 15 min from 8:07 AM"), in place of the number. */
  edgeText?: string;
  /** #1825: the in-service spacing edgeText names, where `headway` is the full-window wait the colour uses (a trunk tail). Lists read this. */
  edgeEvery?: number;
  /** CIV-6523: the clock minutes in `edgeText` that Atlas worked out, from the edge that wrote those words. */
  estimated?: readonly number[];
  /** CIV-3491: the slowest stop on the stretch where every stop reads slower than the row (sharedStretchStopsTop); the row reads "every headway–unevenTop min". */
  unevenTop?: number;
  /** CIV-5368: the shorter end where the stretch's trips come unevenly; the row reads "about unevenLow–headway min". */
  unevenLow?: number;
  /** CIV-6968: the stretch has no regular wait to name, so the row reads this word (noRegularLabel), as a destination row does. No reader
   * shows `headway` then (sharedRowFigure, sharedRowNumber); `longestWait` is its longest wait in minutes, where known (the MCP gives it). */
  irregular?: { word: string; longestWait?: number; /** CIV-6775: set where the word is the stretch's trips. */ trips?: StretchTripHours };
  /** CIV-6758: the frequency filter dims the row, as it dims a destination row: the map draws none of the stretch. */
  dimmed?: true;
  hover: HoveredBranch;
  /** CIV-6967: what the line shows while a chart hour is hovered (withHoveredParts), null where it is left out; at rest it reads the fields above. */
  atHour?: (hour: number) => CardSharedFigure | null;
  /** CIV-7056: the destination row this line stands for, where the card keeps one direction and names it on its line (CATS 3, Sunday 6-9 AM). */
  standsFor?: CardRow;
}

export interface CardGroup {
  /** The direction group the rows come from (also the hour chart's input). */
  source: RouteCardDirectionGroup;
  dirId: number;
  boundLabel?: string;
  shared: CardSharedRow | null;
  /** A route that fails the filter as a whole can still have a shared stretch that passes. */
  onlySharedPasses: boolean;
  rows: CardRow[];
  /** Span-only branches not already a row: one row each when there is one, else one row naming them all. */
  spanRows: CardSpanRow[];
  hasVisibleRows: boolean;
  /** CIV-6218: the direction runs but had nothing to show, so its rows were filled in from its stretch or its trips. */
  filledIn?: true;
  /** CIV-6855: a direction the card left out before #2060's fix. Its rows without hours don't call back a period line the others make needless. */
  broughtBack?: true;
  /** CIV-7056: the card left this brought-back direction out before, so its notes now read both directions' hours; a card that already showed both keeps its notes. */
  added?: true;
  /** CIV-6855: the card would have no row, so this one is read from the start or end the route's list names. */
  readsEdge?: true;
  /** CIV-6940: the rows, as the data names them, that came off or took another name because none of their own buses run then. */
  borrowed?: ShapeProperties[];
  /** CIV-6940: any row of the group was put right (borrowedRowFixes). */
  mended?: true;
}

export interface RouteCardModelInput {
  /** CIV-6261: false leaves the wait across the period's end out of every line's words (the lists add it last), and the Shared stretch line only the card adds (CIV-6820). */
  waitAcross?: boolean;
  /** CIV-6940: the rows as the data gives them, for what the map draws and hides: a row whose number is other buses' (borrowedRowFixes) stays as it is. */
  forMap?: true;
  /** CIV-6775: this build only gives named rows their earlier words (rowsKeptAsMain). */
  earlierRows?: true;
  directions: ShapeProperties[];
  routeShortName: string | null;
  routeLongName: string | null;
  directionGroups: RouteCardDirectionGroup[];
  agencyFeatures?: readonly GeoJSON.Feature[];
  period: TimePeriod;
  maxHeadway: number;
  nightView: boolean;
  /** Compare (CIV-844). */
  stableColors: boolean;
  /** Not read: the card and its report show span rows whether or not the irregular-service filter is on (#1230). */
  hideSpan: boolean;
  /** CIV-995 (b): rows read their stretch's values (default). false keeps each row's own trips: the lists' range and History
   * (routeCardLowestHeadway) and the stop card's no-number words (routeCardNoNumberWords) don't change with the card. */
  stretchValues?: boolean;
  /** #1506: the map colours lines section by section (beta, FEATURES.segmentColours); see RouteCardRowContext.sectionColours. */
  sectionColours?: boolean;
  /** CIV-1959 B3: the trunk line and each branch's own reading or no number, from the pieceReadings data. Behind BRANCH_READINGS_ENABLED. */
  branchReadings?: boolean;
}

export interface RouteCardModel {
  stretchMode: boolean;
  contract: RouteContract | undefined;
  allDay: { filterValue: number | null; limited: boolean } | undefined;
  noRegularService: boolean;
  noRegularLabel: string;
  /** CIV-1251: what a row the card can't give a number reads (noNumberRowLabel): Irregular in a period, or overnight on the Night card. */
  limitedWord: string;
  hasPeriodService: boolean;
  hasPartialPeriodService: boolean;
  /** The longest rider-meaningful gap for the uneven notice (0: none). Read only when the beta flag is on. */
  unevenGap: () => number;
  primaryMultiBranch: RouteCardDirectionGroup | undefined;
  activeRangeDirections: ShapeProperties[];
  doesNotRun: boolean;
  /** CIV-6855: the rows were read from the list's figure on a card whose only line was when the route runs. */
  hadHoursLine?: true;
  /** CIV-7056: no direction names a destination and all read the same number, so a row without a name or a number is still drawn. */
  unnamedRows: boolean;
  /** The groups the card shows. */
  displayGroups: RouteCardDirectionGroup[];
  showDirectionSections: boolean;
  groups: CardGroup[];
  /** Each shown row's number, for the part-period filter notice (CIV-1069). */
  rowHeadways: number[];
  reportServiceLines: string[];
}

/** A row matches the hovered one by headsign (or the core row's headsigns) and, when the hovered row has one, its pattern (#1064). */
