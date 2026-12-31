import type { HoveredBranch, ShapeProperties } from './cardTypes';
import { directionBranchFallback } from './headsignDisplay';
import { dirIdNum } from './routeCardTrunk';
import { branchCodeOf, letterBranchCode } from './branchCode';
import { headwayAbout } from './headwayText';
import { frequencyShown, frequencyText, frequencyWithLowText } from './frequencyDisplay';
import { IRREGULAR_PERIOD_SHORT_LABEL, noNumberRowLabel } from './noticeCopy';
import { UNEVEN_SHARED_RANGE_RULE } from './unevenSharedRange';
import { type CardRow, type CardSharedFigure, type CardSharedRow, type CardGroup } from './routeCardRowTypes';

export function matchesHoveredBranch(hoveredBranch: HoveredBranch | null, headsign: string | null | undefined, routeVariant: string | null | undefined): boolean {
  return (hoveredBranch?.headsign === headsign || hoveredBranch?.headsigns?.includes(headsign ?? '') === true)
    // CIV-5558 (#1728, after #586 and #694): a card row's hover always names its pattern, '' for the row with none, so a
    // plain "to Highway 407 Carpool" row never lights the "from Church St. + Dunn St." row sharing its destination.
    // Only a hover with no pattern at all (a map or chart hover) means every pattern to that destination.
    && (hoveredBranch?.routeVariant == null || (routeVariant ?? '') === hoveredBranch.routeVariant);
}

/** The row is the hovered one (the Shared stretch row's hover lights only itself, not the rows it combines). */
export function rowIsHovered(hoveredBranch: HoveredBranch | null, row: { dirId: number; feature: ShapeProperties }): boolean {
  return dirIdNum(hoveredBranch?.directionId) === dirIdNum(row.dirId) && hoveredBranch?.isCore !== true
    && matchesHoveredBranch(hoveredBranch, row.feature.headsign, row.feature.routeVariant);
}

/** The Shared stretch / Combined row of this group is hovered. */
export function sharedIsHovered(hoveredBranch: HoveredBranch | null, dirId: number): boolean {
  return hoveredBranch?.isCore === true && dirIdNum(hoveredBranch.directionId) === dirIdNum(dirId);
}

/** CIV-1456: the row's branch ID, from processing's headsign code, the route_variant or a lettered short name, in that order. */
export function rowBranchCode(row: Pick<ShapeProperties, 'branchCode' | 'routeVariant' | 'routeShortName'>, base: string): string | null {
  // Processing already settled which letters count (headsignBranchCode, letterBranchCode), so its code is read as it is.
  const own = row.branchCode?.trim();
  return (own && base && own.startsWith(base) && letterBranchCode(own.slice(base.length), base)) || (branchCodeOf(row.routeVariant, base) ?? branchCodeOf(row.routeShortName, base));
}

/** A row label led by its branch ID, in the card's "variant · label" form; unchanged with no ID or one it already shows. */
export function withBranchCode(label: string, code: string | null): string {
  if (!code) return label;
  if (!label) return code;
  return label.toUpperCase().startsWith(code.toUpperCase()) ? label : `${code} · ${label}`;
}

export function rowHover(dirId: number, headsign: string | null | undefined, routeVariant?: string | null): HoveredBranch | null {
  if (!headsign) return null;
  return { directionId: dirId, headsign, routeVariant: routeVariant ?? '' };
}

/**
 * One direction's card lines, label and value, row by row: the shared stretch (with each branch's spread), each branch
 * row and each span-only row. The one reading of what the card shows, for the issue report (#1230) and Live's Scheduled
 * rows (CIV-2045: Live reads the card's rows, never its own range across stops).
 */
export function cardGroupLines(group: CardGroup, gi: number, limitedWord: string, /** The shared line adds each branch's spread (the report); off where the branch rows follow on screen (Live). */ branchSpread = true): { label: string; value: string; shared?: true; estimated?: readonly number[] }[] {
  const shown = group.rows.map(row => ({ row, value: row.night ? null : row.display(null).value }));
  const branchHeadways = [...new Set(shown
    .map(({ value }) => (value && !value.isLimited ? value.headway : undefined))
    .filter((h): h is number => h != null))].sort((a, b) => a - b);
  const sharedLines = group.shared
    ? [{ label: group.shared.label, value: group.shared.irregular?.word ?? `${group.shared.edgeText ?? sharedUnevenText(group.shared) ?? frequencyText(group.shared.headway, group.shared.unevenTop, 'about')}${!branchSpread || branchHeadways.length === 0 ? ''
      // CIV-3750: the spread under the one range rule (CIV-1143 B): ends under 5 min apart read as the slowest branch. No
      // ratio cap: every branch's own row follows with its number, as a list's slow line does (CIV-2909).
      : `; each branch ${frequencyWithLowText(branchHeadways[branchHeadways.length - 1], branchHeadways[0], 'about', { maxRatio: Infinity })}`}`, shared: true as const, ...(group.shared.edgeText != null && group.shared.estimated ? { estimated: group.shared.estimated } : {}) }]
    : [];
  // The report's whole job is completeness: a row whose label is empty (redundant with its section) still gets one (#300).
  const branchLines = shown.map(({ row }) => ({ label: row.label || (row.unnamed ? group.boundLabel : row.feature.headsign?.trim()) || directionBranchFallback(row.feature.directionId ?? gi), value: reportRowValueText(row), ...reportRowEstimated(row) }));
  const spanLines = group.spanRows.filter(span => span.label).map(span => ({ label: span.label, value: span.trips?.words ?? limitedWord }));
  return [...sharedLines, ...branchLines, ...spanLines];
}

/**
 * The words a row's value shows on the card (RouteDirectionRow): its limited words, the trunk-to-branch range, its own
 * words or its number. Null data reads "no data for this period", never a claim that nothing runs (#297).
 */
/**
 * CIV-3750: the Shared stretch row's figure, one reading for the card and its Live schedule line: CIV-3491's range like its
 * stops (the number, then the slowest stop, which sharedStretchStopsTop already checked), else the number with its own words.
 * The Live map card had dropped the range and read one number beside the same row's range off Live.
 */
export function sharedRowFigure(shared: Pick<CardSharedRow, 'headway' | 'edgeText' | 'unevenTop' | 'unevenLow' | 'irregular'>): { headway?: number; trunkHeadway?: number; headwayLabel?: string; limited?: true; limitedLabel?: string } {
  if (shared.irregular) return { limited: true, limitedLabel: shared.irregular.word };
  return shared.unevenTop != null
    ? { headway: shared.unevenTop, trunkHeadway: shared.headway }
    : { headway: shared.headway, headwayLabel: shared.edgeText ?? sharedUnevenText(shared) };
}

/** CIV-6968: the number the Shared stretch row shows: none where it reads "Irregular". */
export const sharedRowNumber = (shared: Pick<CardSharedRow, 'headway' | 'irregular'> | null | undefined): number | null => (shared && !shared.irregular ? shared.headway : null);

/** The Shared stretch line as shown: CIV-3491, a range like its stops ("every 15–28 min") keeps the dot of the row's number. Null while an hour is hovered that it can't be read for (CIV-7212). */
export function sharedShownFigure<H extends number | null = null>(shared: CardSharedRow, hour?: H): CardSharedFigure | (H extends number ? null : never) {
  if (hour != null && shared.atHour) return shared.atHour(hour) as CardSharedFigure | (H extends number ? null : never);
  const estimated = sharedRowEstimated(shared);
  return { ...sharedRowFigure(shared), ...(shared.unevenTop != null ? { colorHeadway: shared.headway } : {}), ...(estimated ? { estimated } : {}) };
}

/** CIV-6523: the clock minutes in the words sharedRowFigure gives that Atlas worked out: the line's own `estimated`, only where those words are its edge words. */
function sharedRowEstimated(shared: Pick<CardSharedRow, 'edgeText' | 'estimated' | 'unevenTop' | 'irregular'>): readonly number[] | undefined {
  return shared.unevenTop == null && shared.edgeText != null && !shared.irregular ? shared.estimated : undefined;
}

/**
 * Whether the card draws a row: one with nothing to name and no number is left out, unless its direction was filled in (CIV-6218,
 * TTC 99: "8 trips from 3–4 PM and 5–7 PM") or the card names no destination at all (`unnamedRows`, CIV-7056: MiWay 101 Sunday 6-9 AM,
 * "every 20 min from 8:01 AM"). A row saying its trips has something to show too (CIV-6775).
 */
export const rowIsDrawn = (row: CardRow, group: Pick<CardGroup, 'filledIn'>, unnamedRows: boolean, shown = row.display(null)): boolean =>
  !!row.label || !!row.night || !!group.filledIn || unnamedRows || shown.value.displayH != null || shown.value.tripCount != null;

/**
 * Whether a row gives a frequency, from its own value and never from a digit in its words: "1 trip from 7–8 PM" gives none. A row read
 * from its stretch can give it in words alone ("every 20 min until 11:41 PM", CIV-6218), and so can a row with no steady number
 * (Niagara 216, "every 30 min until 8:41 PM"). Words that say its own few buses (ownBuses) are trips.
 */
export function rowGivesFrequency(row: CardRow): boolean {
  if (row.night) return row.night.grade != null;
  const { value } = row.display(null);
  if (value.isLimited) return value.edgeText != null && !value.ownBuses;
  return value.headway != null || value.edgeText != null;
}

export function reportRowValueText(row: CardRow): string {
  if (row.night) return row.night.grade != null ? headwayAbout(row.night.grade) : noNumberRowLabel({ nightView: true });
  const { value, limitedLabel } = row.display(null);
  if (value.isLimited) return limitedLabel ?? IRREGULAR_PERIOD_SHORT_LABEL;
  // CIV-6218: a row read from its stretch can have words and no figure of its own (CTA 21 Sunday late: "every 20 min until 11:41 PM").
  if (value.headway == null) return value.edgeText ?? 'no data for this period';
  const range = frequencyShown(value.trunkHeadway, value.headway);
  if (range?.top != null) return frequencyText(range.value, range.top, 'about');
  return value.headwayLabel ?? headwayAbout(value.headway);
}

/**
 * CIV-6523: the clock minutes in the words reportRowValueText gives that Atlas worked out: the row's own `estimated`, only where
 * the words shown are the row's edge words (a number, range or Irregular reading names none).
 */
export function reportRowEstimated(row: CardRow): { estimated?: readonly number[] } {
  if (row.night) return {};
  const { value } = row.display(null);
  return value.estimated && value.edgeText != null && reportRowValueText(row) === value.edgeText ? { estimated: value.estimated } : {};
}

/**
 * CIV-3805 (#2106; manager 2026-12-02, Option 1's own words "when the row above already names where it goes"): a row
 * that would read "from A to B" names only "from A" when the row directly above it, as shown, ends with "to B". A row
 * shortened this way no longer names B, so the next row keeps its destination.
 */
export function shortenUnderSameDestination(rows: CardRow[]): CardRow[] {
  const out: CardRow[] = [];
  for (const row of rows) {
    const above = out[out.length - 1];
    const short = row.originOnly && above && above.label.endsWith(row.originOnly.destination) ? row.originOnly.label : null;
    out.push(short ? { ...row, label: short } : row);
  }
  return out;
}

/** CIV-5368: an uneven stretch's range words ("about 3–5 min"), by the one range formatter under its settled rule; undefined when steady. */
export function sharedUnevenText(shared: Pick<CardSharedRow, 'headway' | 'unevenLow'>): string | undefined {
  return shared.unevenLow != null ? frequencyText(shared.unevenLow, shared.headway, 'about', { settledRule: UNEVEN_SHARED_RANGE_RULE }) : undefined;
}
