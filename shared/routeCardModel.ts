import type { ShapeProperties } from './cardTypes';
import { copyAsBefore } from './rowsAsBefore';
import { PERIOD_MINUTES, type PeriodKey } from './config';
import { periodTripRanges } from './periodActiveRanges';
import { resolveBranchLabel } from './format';
import { hasDirectionPeriodService, periodEdgeText, rowIrregularInPeriod } from './effectiveHeadway';
import { estimatedFrom } from './routeEstimatedMinutes';
import { headwayPeriodShape, saysStartOrStop } from './headwayText';
import { buildRouteServiceSummary } from './routeFacts';
import { unevenPeriodMaxGap } from './routeCardUneven';
import { rowOwnTreatment, rowOwnTripsEven, rowRuleWords, rowTrips } from './rowTrips';
import { isStartingLegRow, routeCardRowValue, startingLegStopOrder, mapGivesNoValue } from './routeCardRowValue';
import { ownDeparturesInPeriod, rowHasNoOwnTrips, rowShowsNothing } from './ownDepartures';
import { dirIdNum, mainStretchHover, oneRowMainStretchHeadway, routePartMeetsFilter, sharedStopIdsForBranches, sharedStretchUnevenLow, sparklineSourceDirections, stretchSharedGap } from './routeCardTrunk';
import { sharedStretchStopsTop } from './sharedStretchStops';
import { directionStretch, rowOwnStop, rowStretch } from './measuringStop';
import { departuresInPeriodClockHours, ownTripsInPeriod } from './routeRuns';
import { countsArrivals, stretchStopOnlyDropsOff, stretchTripCount } from './stretchTripCount';
import { shouldShowDirectionSections } from './routeCardDirectionLayout';
import { originOnlyLabel, rowLabelWithOrigin } from './rowOriginLabel';
import { branchBase, namesBranches } from './branchCode';
import { hasStretchRoles, routeFilterAllDayContract, routeFilterContract, rowStretchRunByOthers } from './stretchCard';
import { branchRowValue, directionPieceTreatments, namedRowPiece, tailText } from './branchReadings';
import { BRANCH_READINGS_ENABLED } from './rules/flags';
import { MIN_CARD_ROW_DEPARTURES } from './rules/frequency';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import { HEADWAY_NO_SERVICE_FROM } from './rules/limits';
import { featurePassesHeadwayFilter } from './routeHeadwayFilter';
import { noNumberRowLabel, SHARED_STRETCH_LABEL, sharedStretchLabel } from './noticeCopy';
import { runningRowsOf, stretchReadRowOf, type RouteCardDirectionGroup } from './routeCardDirectionGroups';
import { keptRow } from './routeCardKeptRows';
import { edgeCardGroup, setOffCardGroup } from './routeCardAddedGroups';
import { setOffRowsOf, startsLate, type SetOffRow } from './routeCardSetOffRows';
import { saysFewTrips, spanRowTrips } from './routeCardTripRows';
import { withoutSplitPathCounts, withSharedStopLine, withSharedStopRows } from './splitPaths';
import { totalDepartures } from './combinedService';
import { rowsRunWholeStretch } from './tripsLeftOut';
import { fewOwnTripsWords, keptRowTrips, ownTripsOfFilledRow, tripsByHourWords, tripsInHours, type TripWords } from './keptRowWords';
import { routePartwayEdge } from './partwayEdge';
import { directionRunsIn, directionsWithOwnLine } from './routeCardEmptyCard';
import { borrowedRowFixes, type BorrowedRowFix } from './borrowedRowNumbers';
import { type SharedStretchReading } from './hourChartModel';
import { rowNightGrade } from './nightService';
import { countsOtherRoutesBuses, hasNoStretchLine, hasUnevenLine, hidesQuietEdge } from './lastStopLines';
import { keepNamedRows, rowReadsWithoutLine } from './rowsKeptAsMain';
import { rowsOnSharedStretch, sharedLineBranchingOnly, withPartOfRoute } from './routeCardSharedLine';
import { keepLastWordsTogether, type CardRow, type CardRowDisplay, type CardSpanRow, type CardSharedRow, type StretchTripHours, type CardGroup, type RouteCardModelInput, type RouteCardModel } from './routeCardRowTypes';
import { rowBranchCode, withBranchCode, rowHover, cardGroupLines, shortenUnderSameDestination } from './routeCardRowHelpers';
import { directionHeadlineWork, stampedHeadline, sharedStretchEdge, noTripsInPeriodGroups, partWeekRowsWorded } from './routeCardDirectionReadings';

export function buildRouteCardModel(input: RouteCardModelInput, oneKept = false): RouteCardModel {
  const { directions, directionGroups, agencyFeatures, period, maxHeadway, nightView, stableColors } = input;
  const stretchValues = input.stretchValues !== false;
  const branchReadings = input.branchReadings ?? BRANCH_READINGS_ENABLED;
  // Frequency focus: rows come from the stretches, and the route-level number is the filter's own value with its range.
  const stretchMode = hasStretchRoles(directions);
  const contract = routeFilterContract(directions, period);
  // All day reads the route's all-day filter value (routeAllDayHeadway), the same as the lists.
  const allDay = period === 'all' ? routeFilterAllDayContract(directions) : undefined;
  const noRegularService = (contract != null && contract.filterValue == null && contract.runs)
    || (allDay != null && allDay.filterValue == null);
  const noRegularLabel = noNumberRowLabel({ nightView });
  const limitedWord = noRegularLabel;
  // #1823: rows whose stretch another destination's row runs too read their own trips (rowStretchRunByOthers).
  const stretchRunByOthers = new Set(stretchMode && stretchValues ? directionGroups.flatMap(group =>
    group.realTier.filter(d => rowStretchRunByOthers(d, group.directionFeatures ?? group.realTier, period))) : []);
  const hasPeriodService = period === 'all' || directionGroups.some(group =>
    // #773: a row that reads "Runs irregularly" for a long gap (waitNotCadence) still runs in the period.
    group.realTier.some(direction => { const t = rowTrips(direction, period, { stretch: stretchValues, stretchRunByOthers: stretchRunByOthers.has(direction) }); return t.value != null || t.waitNotCadence === true; }) ||
    group.span.length > 0,
  );
  const hasPartialPeriodService = period !== 'all' && !hasPeriodService && directions.some(direction =>
    hasDirectionPeriodService(direction, period),
  );
  // Largest multi-branch direction group: the same branches as the Westbound / Eastbound rows.
  const primaryMultiBranch = directionGroups
    .filter(g => g.realTier.length >= 2)
    .sort((a, b) => b.realTier.length - a.realTier.length)[0];
  const activeRangeDirections = sparklineSourceDirections(directions, primaryMultiBranch?.realTier);

  // A direction whose rows are all hidden for the period (#1115) is judged by its lines' names, or none left reads as none named (#2060).
  const noRowNamed = directionGroups.every(g => g.realTier.every(d => !d.headsign));
  const allLackHeadsigns = noRowNamed && directionGroups.every(g => g.realTier.length > 0 || (g.directionFeatures ?? []).every(d => !d.headsign));
  const groupHeadway = (g: RouteCardDirectionGroup) => g.realTier[0]
    ? buildRouteServiceSummary(g.realTier[0]).branch.value
    : null;
  const sameHeadway = noRowNamed && directionGroups.length > 1 && directionGroups.every(g => groupHeadway(g) === groupHeadway(directionGroups[0]));
  // The filter has no value and the route does not run in this period: no rows, no numbers, no "limited" (the map draws nothing).
  // #1277: a period the route only runs part of (TTC 110 Sunday AM, from 7:52 AM) still runs where a row reads its start or
  // end ("every 30 min from 7:53 AM", rowReadsPeriodEdge): the card shows those rows, and only those (no "limited" beside
  // them), not "no scheduled trips".
  const noFilterValue = contract != null && contract.filterValue == null && !contract.runs;
  // CIV-2232: a row whose start or end words gave way to "Runs irregularly" (too few or uneven trips) still runs part of the period.
  const groupsWithWords = (withoutTripWords: boolean) => directionGroups
    .map(group => ({ ...group, realTier: group.realTier.filter(direction => { const t = rowTrips(withoutTripWords ? { ...direction, withoutTripWords } : direction, period, { stretch: stretchValues, branchReadings, stretchRunByOthers: stretchRunByOthers.has(direction) }); return rowRuleWords(t) != null || t.irregularPastHour === true; }), span: [] }))
    .filter(group => group.realTier.length > 0 || sharedStretchEdge(group, period, stretchMode) != null);
  // CIV-6775: picked as before the 4-trip rule, so a row it leaves with no number isn't added here (NJ Transit 163 to Ridgewood Terminal,
  // weekday PM peak): it is one of the rows the card keeps, with its trips and their hours (keepRowsThatWouldGo). Where that leaves the
  // card with no row at all, its trips stay (Vine E, weekday AM peak: "2 trips from 7–9 AM").
  const wordedBefore = noFilterValue && period !== 'all' ? groupsWithWords(true) : [];
  const wordedGroups = noFilterValue && period !== 'all' && wordedBefore.length === 0 ? groupsWithWords(false) : wordedBefore;
  // CIV-6218 (#1883): beside a direction that reads its words, the other direction keeps its place where it runs too (CTA X9 weekday
  // midday: 11 trips to Irving Park with a long break between them, so no figure and no start or end words). It reads its trips and their hours.
  // CIV-7057: where no bus of the direction passes the card's stop, the ones that set off in the period (YRT 5 westbound, weekday 6-9 AM: 8).
  // `opened`: the directions of a card with no line before, which count every bus that sets off (GO 30 Saturday 6-9 AM: 3, one of them passes the stop).
  const opened = new Set<number>();
  // The map's hide setting and the lists read the card as it was before the trip counts (withoutTripWords), so they take none of these rows; its own look back at itself (earlierRows) does.
  const cardItself = input.earlierRows || !directions.every(d => d.withoutTripWords);
  const settingOff = (group: RouteCardDirectionGroup): SetOffRow[] => (nightView || !cardItself || (runningRowsOf(group, directions, period).length > 0 && !opened.has(group.dirId)) ? [] : setOffRowsOf(group.dirId, directions, agencyFeatures, period, input.routeShortName));
  const tripsOnly = new Map<number, RouteCardDirectionGroup>(wordedGroups.length > 0 && !nightView ? directionGroups
    .filter(group => !wordedGroups.some(w => w.dirId === group.dirId))
    .map((group): RouteCardDirectionGroup => ({ ...group, realTier: [...runningRowsOf(group, directions, period), ...settingOff(group).map(row => row.feature)], span: [] }))
    .filter(group => group.realTier.length > 0)
    .map(group => [group.dirId, group] as const) : []);
  const partPeriodGroups = directionGroups.flatMap(group => tripsOnly.get(group.dirId) ?? wordedGroups.filter(w => w.dirId === group.dirId));
  const doesNotRun = noFilterValue && partPeriodGroups.length === 0;
  const displayGroups = doesNotRun ? [] : partPeriodGroups.length > 0 ? partPeriodGroups : directionGroups;
  // CIV-7056: a route with no destinations still shows each direction, named by compass where its line says which way it runs.
  const needsNumbered = allLackHeadsigns && directionGroups.length > 1;
  const showDirectionSections = shouldShowDirectionSections(displayGroups);
  // A destination's name under its direction, the same in the rows and the issue report.
  const destinationLabel = (group: RouteCardDirectionGroup, direction: ShapeProperties, gi: number) => resolveBranchLabel({
    headsign: direction.headsign,
    shortName: input.routeShortName ?? '',
    longName: input.routeLongName ?? '',
    directionId: needsNumbered ? gi : group.dirId,
    multipleDirections: showDirectionSections,
    sectionBoundLabel: showDirectionSections ? group.boundLabel : undefined,
  });
  // CIV-1456: a branch row leads with the branch ID the agency's data names (TTC 52A, GO 41G, Halifax 10B); no ID, no change.
  const base = branchBase(input.routeShortName ?? '');
  // A row speaks for one branch only when nothing else to its destination in that direction carries another ID (or none):
  // a row that stands for 10A, 10B and 10C to one stop, or a stretch row several variants share, gets no ID.
  const destinationKey = (d: ShapeProperties) => (d.headsign ?? '').trim().toLowerCase();
  const rowCode = (group: RouteCardDirectionGroup, d: ShapeProperties): string | null => {
    const code = rowBranchCode(d, base);
    if (!code) return null;
    const key = destinationKey(d);
    if (group.realTier.filter(r => destinationKey(r) === key).length > 1) return code;
    const peers = (group.directionFeatures ?? directions.filter(x => dirIdNum(x.directionId) === dirIdNum(group.dirId))).filter(x => destinationKey(x) === key);
    return peers.every(p => rowBranchCode(p, base) === code) ? code : null;
  };
  // CIV-3036 (Ryan picked 1, 2026-11-26): where another row in the direction leads with a branch ID, a row with none leads
  // with the plain route number, so the rows read alike (TTC "504C · to Roncesvalles", then "504 · to Dundas West").
  const rowLeadCode = (group: RouteCardDirectionGroup, d: ShapeProperties): string | null =>
    rowCode(group, d) ?? ([...group.realTier, ...group.span].some(x => x !== d && rowCode(group, x) != null) ? base : null);
  const branchLabel = (group: RouteCardDirectionGroup, direction: ShapeProperties, gi: number) =>
    withBranchCode(rowLabelWithOrigin(destinationLabel(group, direction, gi), direction, group.realTier), rowLeadCode(group, direction));
  const branchOriginOnly = (group: RouteCardDirectionGroup, direction: ShapeProperties, gi: number): CardRow['originOnly'] => {
    const destination = destinationLabel(group, direction, gi);
    const origin = originOnlyLabel(destination, direction, group.realTier);
    return origin ? { label: withBranchCode(origin, rowLeadCode(group, direction)), destination } : undefined;
  };
  // CIV-3911: filled only while a row under a Shared stretch line with its words is read again (below).
  const ownWordsUnderShared = new Set<ShapeProperties>();
  const rowContext = { period, hoveredHour: null, stretchMode, allDay, contract, noRegularService, maxHeadway, stretchValues, sectionColours: input.sectionColours, branchReadings, stretchRunByOthers, ownWordsUnderShared, waitAcross: input.waitAcross };
  const rowDisplay = (d: ShapeProperties, pooledMainH?: number, sharedRowShown?: boolean, oneRowMainH?: number) => (hoveredHour: number | null): CardRowDisplay => {
    const value = routeCardRowValue(d, { ...rowContext, hoveredHour, pooledMainH, sharedRowShown, oneRowMainH });
    return {
      value,
      limitedLabel: value.isLimited && value.edgeText ? value.edgeText : value.rowNoRegular || value.isLimited
        ? (word => (stableColors ? keepLastWordsTogether(word) : word))(value.rowNoRegular ? noRegularLabel : limitedWord)
        : undefined,
      // Compare (CIV-844): a row that reads "Irregular" puts the whole
      // destination name on its line and the value under it (the row's own wrap layout), never "to Roncesval…".
      singleLine: !(stableColors && value.rowNoRegular),
      valueEnd: stableColors && value.rowNoRegular,
    };
  };

  // CIV-6758: a Shared stretch row dims as a destination row does, where the map draws none of it: no line of its direction meets the
  // filter, and neither does the stretch alone (CIV-82), by the check behind the card's "only the shared stretch runs" note.
  let stretchMeets: number[] | undefined;
  const sharedDims = (group: RouteCardDirectionGroup): boolean => {
    const lines = [...group.realTier, ...(group.directionFeatures ?? [])];
    if (nightView || maxHeadway === Infinity || lines.length === 0 || lines.some(d => featurePassesHeadwayFilter(d, period, maxHeadway))) return false;
    stretchMeets ??= routePartMeetsFilter(agencyFeatures, directions, period, maxHeadway);
    return !stretchMeets.some(dir => dirIdNum(dir) === dirIdNum(group.dirId));
  };

  // CIV-6800: where the map draws none of the stretch, hovering its row draws none either: no stops to cut it by.
  const dimmedStretch = (group: RouteCardDirectionGroup, shared: CardSharedRow): CardSharedRow => (sharedDims(group)
    ? { ...shared, dimmed: true, hover: { ...shared.hover, sharedStopIds: undefined } } : shared);

  // CIV-3965 (Ryan, 2026-12-05: "Then it should only be in the applicable direction I think?"): the Shared stretch line shows only
  // in a direction that branches. A direction whose trips all go to one place and that shows one row (OC Transpo 40 northbound, one
  // pattern to St-Laurent) has no stretch shared by branches; its row reads as a direction's only row does (CIV-1447). A direction
  // with another destination, even one with no row this period, keeps its line: that line counts the other branch's trips too.
  const noLineForOneRow = (group: RouteCardDirectionGroup): boolean => stretchValues && !nightView && sharedLineBranchingOnly(group) && group.realTier.length === 1
    && new Set([...group.realTier, ...group.span, ...(group.directionFeatures ?? directions.filter(x => dirIdNum(x.directionId) === dirIdNum(group.dirId)))]
      .map(destinationKey)).size === 1;

  // CIV-6260: the line names the buses it counts, from the branch IDs its own rows lead with, where the agency gives the letters itself.
  // CIV-6814: a line that names its branches lights the streets those branches share, a named branch with an irregular row included
  // (TTC 123's 123F), or hovering it lit streets a branch in its own name never runs.
  const stretchNames = (group: RouteCardDirectionGroup, features: ShapeProperties[]): { label: string; headsigns: string[] } => {
    const lineRows = rowsOnSharedStretch(features);
    const codes = !namesBranches(lineRows) ? [] : [...new Set(lineRows.map(d => rowLeadCode(group, d)).filter((c): c is string => c != null))]
      .sort((x, y) => (x === base ? -1 : y === base ? 1 : x.localeCompare(y)));
    const headsigns = codes.length < 2 ? [] : lineRows.filter(d => rowLeadCode(group, d) != null).map(d => d.headsign).filter((h): h is string => !!h);
    return { label: sharedStretchLabel(codes), headsigns };
  };

  /** CIV-6940: a row whose number is other buses', put right (borrowedRowFixes): off the card, under the places its buses go to, or read from its own. */
  const mendBorrowedRow = (group: RouteCardDirectionGroup, gi: number, row: CardRow, fix: BorrowedRowFix, all: readonly CardRow[]): CardRow[] => {
    const d = row.feature;
    if (fix.fix === 'leave') return [];
    if (fix.fix === 'trips') {
      const own: ShapeProperties = { ...d, departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour, departuresInDay: undefined };
      return [keptRow(row, period, noRegularLabel, keptRowTrips(own, period, noRegularLabel, d.stopPeriodEdges?.[fix.stop]?.[period as PeriodKey], undefined, fix.trips))];
    }
    if (fix.fix === 'own') {
      const { every } = fix;
      return [{ ...row, display: (hoveredHour: number | null): CardRowDisplay => {
        const shown = row.display(hoveredHour);
        if (hoveredHour != null) return shown;
        const { colorHeadway } = shown.value;
        return { ...shown, value: { ...shown.value, displayH: every, headway: every, shownHeadway: every, shownThen: undefined, trunkHeadway: undefined, edgeText: undefined, estimated: undefined, headwayLabel: undefined, colorHeadway: colorHeadway == null ? colorHeadway : Math.max(colorHeadway, every) } };
      } }];
    }
    const [first, ...rest] = fix.to;
    const places = [destinationLabel(group, first, gi), ...rest.map(to => destinationLabel(group, to, gi).replace(/^to /i, ''))].filter(Boolean).join(' / ');
    const starts = isStartingLegRow(d);
    // A row for buses that start partway keeps its "from A"; any other is named as a row of the pattern that runs.
    const names = fix.to.map(to => to.headsign ?? '');
    const feature: ShapeProperties = { ...d, headsign: names.join(' / '), routeVariant: starts ? d.routeVariant : first.routeVariant };
    const peers = starts ? [feature, ...all.filter(r => r !== row).map(r => r.feature)] : group.realTier;
    const label = withBranchCode(rowLabelWithOrigin(places, feature, peers), rest.length === 0 ? rowLeadCode(group, first) : null);
    const origin = starts ? originOnlyLabel(places, feature, peers) : null;
    const hover = rest.length > 0 ? { directionId: group.dirId, headsigns: [feature.headsign!, ...names] } : rowHover(group.dirId, first.headsign, starts ? d.routeVariant : first.routeVariant);
    // The hour hover (CIV-6914) never counts d's own trips as the renamed row's; a "from" row counts the ones at its own stop.
    const renamed: CardRow = { ...row, ...(starts ? {} : { borrowedFeature: true as const }), feature, line: d, label, originOnly: origin ? { label: origin, destination: places } : undefined, hover: hover && row.hover?.mapLine ? { ...hover, mapLine: { headsign: first.headsign ?? '', routeVariant: first.routeVariant ?? '' } } : hover };
    // With no number of its own, a row for 1 to 3 buses says their trips, as any row does (CIV-6775): every bus at the stop it reads, since none there is its
    // own and so few buses are never split between places it names and places it leaves out (placesServed).
    const stretch = rowStretch(d) as { departuresByHour?: Record<string, number> } | null, stop = rowOwnStop(d), resting = row.display(null).value;
    const atStop = stop == null || !stretch?.departuresByHour || starts || !resting.rowNoRegular || resting.headwayLabel != null ? 0
      : departuresInPeriodClockHours([{ departuresByHour: stretch.departuresByHour }], period as PeriodKey) ?? 0;
    const few = atStop > 0 ? fewOwnTripsWords({ ...d, stopOwnDepartures: { [stop!]: { [period]: atStop } } }, period) : undefined;
    return [few ? keptRow(renamed, period, noRegularLabel, few) : renamed];
  };

  const buildGroup = (directionGroup: RouteCardDirectionGroup, gi: number, readStamp = true, mendBorrowed = true): CardGroup => {
    // CIV-3964 (agency setting originOwnTripRows only): on the Night card an origin row the agency named shows only where its own
    // trips run at night (it kept its row for the period views' "No trips" words, originRowStays).
    const group = nightView && directionGroup.realTier.some(d => d.originRowStays === true && rowNightGrade(d) == null)
      ? { ...directionGroup, realTier: directionGroup.realTier.filter(d => !(d.originRowStays === true && rowNightGrade(d) == null)) }
      : directionGroup;
    // CIV-3890: the card's headline comes from the direction's reading (directionReading), as the hour chart's bars do.
    const work = directionHeadlineWork(group, period, { agencyFeatures, maxHeadway, stretchMode, nightView, branchReadings, forLists: input.waitAcross === false });
    const { groupShared, sharedEdge, hasCoreSummary: groupHasCoreSummary, coreHeadway: groupCoreHeadway } = work.parts;
    // CIV-3886: the headline is the one the release stamped (CIV-3885) where it has one for this view, else the reading's own.
    const stamped = readStamp ? stampedHeadline(group, period, { maxHeadway, nightView, agencyFeatures, branchReadings }) : undefined;
    // A stamped "none" reads the direction itself, as the hour chart does (directionReadings): a release stamped before a rule gave the
    // direction its line (CIV-6820) would keep it off until that agency's next build, and with it every bus the row leaves out (CIV-6775).
    const headline = stamped ?? (input.earlierRows && rowReadsWithoutLine(group.realTier, period) ? null : work.headline);
    // Without branch pieces the headline is the Shared stretch row's own figure; with them it is the trunk line's (below),
    // and the row's figure stays the parts' (its hover still reads it).
    const rowHeadline: SharedStretchReading | null = noLineForOneRow(group) ? null : work.branch?.pieces
      ? (groupHasCoreSummary && groupCoreHeadway != null ? { headway: groupCoreHeadway, ...(sharedEdge ? { edge: sharedEdge } : {}) } : null)
      : headline;
    const onlySharedPasses = groupShared != null && maxHeadway !== Infinity
      && group.realTier.some(d => !featurePassesHeadwayFilter(d, period, maxHeadway));
    const groupSharedStopIds = groupShared?.stopIds ?? (groupHasCoreSummary ? sharedStopIdsForBranches(group.realTier) : []);
    const coreHeadsigns = group.realTier
      .filter(d => !rowIrregularInPeriod(d, period) && d.tier !== 'span' && !/drop[- ]?offs?\s+only/i.test(d.headsign ?? ''))
      .map(d => d.headsign)
      .filter((headsign): headsign is string => !!headsign);
    // Atlas-Internal#2053: with stretch data the row's figure is the main stretch's, so its hover lights that stretch. The list
    // above is empty where the row comes from the trunk line alone, and the hover then lit nothing.
    const stretchHover = (stretchMode && !groupShared && mainStretchHover(group.directionFeatures ?? group.realTier, group.realTier))
      || { sharedStopIds: groupSharedStopIds, headsigns: coreHeadsigns };
    // CIV-3491 (Ryan, 2026-12-01, "1"): where every stop on the shared stretch reads slower than the row (the stops' pooled
    // evenness test refused the merged departures), the row reads as a range like its stops ("every 15–28 min").
    const unevenTop = groupHasCoreSummary && groupCoreHeadway != null && !sharedEdge && !nightView && period !== 'all'
      ? sharedStretchStopsTop(agencyFeatures, group, period, groupCoreHeadway) : null;
    // CIV-3865: a line read from a stretch that runs unevenly in the period says so ("every 15 min, with one 32 min gap").
    // CIV-6793: a line that reads the longer of two long waits names both too, unless it reads a range ("every 21–32 min"), which it keeps.
    const ownGap = stretchMode && !nightView && !sharedEdge && groupShared == null ? stretchSharedGap(group, period, groupCoreHeadway, input.waitAcross !== false) : undefined;
    const readsLongerWait = ownGap?.gaps != null && ownGap.every !== groupCoreHeadway;
    const unevenLow = rowHeadline && stretchMode && !nightView && !rowHeadline.edge && (!ownGap || readsLongerWait) && unevenTop == null && period !== 'all'
      ? sharedStretchUnevenLow(group, period, rowHeadline.headway) : null;
    const sharedGap = readsLongerWait && (unevenTop != null || unevenLow != null) ? undefined : ownGap;
    // CIV-6261: the trunk line names the one wait across the period's end; of the long waits inside the period, only two on a line that
    // reads the longer of them, where it reads no range (CIV-6793).
    const trunkGap = (headway: number, readsRange: boolean) => {
      const gap = stretchMode && !nightView && input.waitAcross !== false ? stretchSharedGap(group, period, headway) : undefined;
      return gap?.acrossEnd || (gap?.gaps && gap.every !== headway && !readsRange) ? headwayPeriodShape(gap) : undefined;
    };
    const sharedRow: CardSharedRow | null = rowHeadline
      ? {
        // CIV-1251: one name for the shared part of a route; how its number was worked out belongs in the glossary.
        label: SHARED_STRETCH_LABEL,
        headway: rowHeadline.headway,
        ...(rowHeadline.edge ? { edgeText: periodEdgeText(rowHeadline.edge), ...estimatedFrom(rowHeadline.edge) } : rowHeadline.words ? { edgeText: rowHeadline.words } : sharedGap ? { edgeText: headwayPeriodShape(sharedGap) } : {}),
        ...(unevenTop != null && !sharedGap ? { unevenTop } : {}),
        // CIV-5368 (Ryan, 2026-12-13, "1"): a stretch whose trips come unevenly reads as a range, combined_frequency's reading to its number.
        ...(unevenLow != null ? { unevenLow } : {}),
        hover: { directionId: group.dirId, ...stretchHover, sharedHeadway: rowHeadline.headway, isCore: true },
      }
      : null;
    // CIV-1447: a direction whose only row is a branch reads the range from the main stretch to that branch.
    const oneRowMainH = stretchMode && !nightView && sharedRow == null ? oneRowMainStretchHeadway(group, period) ?? undefined : undefined;

    const rows: CardRow[] = group.realTier.map((d, i) => {
      const base = {
        id: `${group.dirId}:${i}:${(d.headsign ?? '').trim().toLowerCase()}:${d.routeVariant?.trim().toLowerCase() ?? ''}`,
        dirId: group.dirId,
        feature: d,
        label: branchLabel(group, d, gi),
        originOnly: branchOriginOnly(group, d, gi),
        hover: rowHover(group.dirId, d.headsign, d.routeVariant),
      };
      if (nightView) {
        // The row's night grade: 30, 60 or 90, the strictest night check it passes, as the Night list reads it
        // (an upper bound, never overstated; CIV-1329).
        const grade = rowNightGrade(d);
        return { ...base, night: { grade, partOfRoute: d.nightServicePartOfRoute === true }, display: rowDisplay(d) };
      }
      const display = rowDisplay(d, group.pooledMain?.feature === d ? group.pooledMain.headway : undefined, sharedRow != null, oneRowMainH);
      // CIV-3802: a row the agency named reads its piece reading (the trunk's, or its own branch's) wherever the data gives it a number,
      // as other branch rows do. A piece with no number (the steadiness test withholds the figure) reads "Irregular", the existing verdict,
      // never the row's own trips: GO LW PM peak "to Aldershot" would read every 60 from the 4 trains that end there. Only rows the pipeline marked (stretchNamedRow).
      const piece = branchReadings ? namedRowPiece(d, period) : null;
      if (!piece) return { ...base, display };
      if (piece.t === 'limited') {
        return { ...base, display: (hoveredHour: number | null): CardRowDisplay => {
          const shown = display(hoveredHour);
          const own = branchRowValue(shown.value, piece, stableColors ? keepLastWordsTogether(noRegularLabel) : noRegularLabel);
          return { ...shown, value: own.value, limitedLabel: own.limitedLabel, singleLine: !stableColors, valueEnd: stableColors };
        } };
      }
      return { ...base, display: (hoveredHour: number | null): CardRowDisplay => {
        const shown = display(hoveredHour);
        return { ...shown, value: branchRowValue(shown.value, piece, noRegularLabel).value, pieceNumber: true as const };
      } };
    });
    // CIV-995 Q2 (Ryan, 2026-11-13): now that a direction's main row reads every bus on its stretch, the Shared stretch row
    // often repeats its number. It is left out when it shows exactly the same number as a main row of the group, and kept
    // whenever they differ (or it words a late start or early end). Only on the card (stretchValues): the stop card's
    // no-number words and the lists read the model as before.
    // CIV-6261: a main row that names the wait across the period's end says it for the line too: the line keeps its plain number, and
    // stays off where it would have repeated the row without the words.
    // CIV-6940: a row whose number is other buses' is mended below, so it never speaks for the Shared stretch line here.
    const direction = directions.filter(d => dirIdNum(d.directionId) === dirIdNum(group.dirId));
    const fixesFor = (list: CardRow[]): Map<ShapeProperties, BorrowedRowFix> => nightView || input.forMap || !mendBorrowed ? new Map() : borrowedRowFixes(list.flatMap(row => {
      const { value } = row.display(null);
      // A row whose number is only in its words ("every 14 min until 5:49 PM", CTA 28 to Adams & Canal, weekday 3-7 PM) shows one too.
      const hasNumber = (v: typeof value) => /\bevery \d/.test(v.edgeText ?? '') || !(v.isLimited || v.rowNoRegular || (v.headway == null && v.edgeText == null));
      // So does one the 4-trip rule leaves without its number (PVTA R14 to Feeding Hills via Maple, weekday 6-9 AM: "every 72 min" from 3 buses to Pheasant Hill).
      const before = hasNumber(value) || value.tripCount != null || row.feature.withoutTripWords ? value : routeCardRowValue({ ...row.feature, withoutTripWords: true }, rowContext);
      const numbered = hasNumber(value) || (hasNumber(before) && (before.shownHeadway ?? before.headway ?? 0) > PERIOD_COVERAGE_MAX_HEADWAY);
      return !numbered ? [] : [{ feature: row.feature, shown: value.shownHeadway ?? value.headway, worded: value.edgeText != null || value.headwayLabel != null, timed: saysStartOrStop(value.headwayLabel ?? value.edgeText ?? '') }];
    }), list.map(row => row.feature), direction, period);
    const borrowing = fixesFor(rows);
    const speaking = rows.filter(row => !borrowing.has(row.feature));
    const mainRowWords = speaking.some(row => row.feature.stretchRole === 'main' && !row.night && row.display(null).value.edgeText != null);
    const rowNames = (words: string | undefined) => words == null ? undefined : speaking.find(row => row.feature.stretchRole === 'main' && !row.night && row.display(null).value.edgeText === words);
    const plainRepeat = (words: string | undefined) => rowNames(words) != null;
    const acrossEndWords = sharedGap?.acrossEnd ? headwayPeriodShape(sharedGap) : undefined;
    if (sharedRow && acrossEndWords && mainRowWords) { delete sharedRow.edgeText; delete sharedRow.estimated; }
    const repeats = sharedRow != null && stretchValues && !sharedRow.edgeText && sharedRow.unevenLow == null && (plainRepeat(acrossEndWords) || speaking.some(row => {
      if (row.feature.stretchRole !== 'main' || row.night) return false;
      const v = row.display(null).value;
      // A main row reading the range from that number to its short end (#1502) repeats it too.
      return !v.isLimited && !v.headwayLabel && (v.trunkHeadway ?? v.headway) === sharedRow.headway;
    }));
    let shared = repeats ? null : sharedRow;
    let finalRows = rows;
    // CIV-1959 B3 (BRANCH_READINGS_ENABLED, data from ATLAS_BRANCH_READINGS=1): with the headline from the trunk, the branch wait
    // must be visible. The trunk is one line, always shown (no 0.65 rule), and each branch is its own line from its piece:
    // a reading, "every N until HH:MM" for a tail, or the no-number words (noNumberRowLabel) for a piece with too few or uneven trips. A branch the card hid for the period (#1115)
    // gets its line back. The main stretch's own row stays (it names a destination) and the trunk line is left out only when that row already reads the same number.
    // CIV-3777 (Brampton and TransLink 314 only, CIV-4956; feature branchLinesUnderNoNumberTrunk): where the trunk has no number, the branches still read their own lines;
    // the trunk gets no line of its own.
    const rowBranch = work.rowBranch;
    const { slotFeatures, hasSlot, pieces } = rowBranch
      ?? { slotFeatures: [] as ShapeProperties[], hasSlot: (_index: number) => false, pieces: null };
    if (pieces) {
      // Branch pieces always give a trunk reading; a stamp that says none (a release that disagrees) never blanks the line.
      const trunkValue = pieces.trunk.t === 'limited' ? null : (headline ?? work.headline)!.headway;
      // The trunk is one line, always shown, unless a main row already reads exactly that number (Ryan, CIV-995 Q2: not twice).
      // CIV-3491: the trunk line reads like its stops too. CIV-5368: and an uneven stretch's range, as the shared row does (it dropped it before).
      const top = trunkValue != null && period !== 'all' ? sharedStretchStopsTop(agencyFeatures, group, period, trunkValue) : null;
      const low = trunkValue != null && top == null && !nightView && period !== 'all' ? sharedStretchUnevenLow(group, period, trunkValue) : null;
      const acrossWords = trunkValue != null ? trunkGap(trunkValue, top != null || low != null) : undefined;
      const mainRowIsTrunk = pieces.trunk.t === 'reading' && (plainRepeat(acrossWords) || speaking.some(row => {
        if (row.feature.stretchRole !== 'main' || row.night) return false;
        const v = row.display(null).value;
        return !v.isLimited && !v.headwayLabel && (v.trunkHeadway ?? v.headway) === trunkValue;
      }));
      shared = trunkValue == null ? shared : mainRowIsTrunk ? null : {
        label: SHARED_STRETCH_LABEL,
        headway: trunkValue,
        ...(pieces.trunk.t === 'tail' ? { edgeText: tailText(pieces.trunk), edgeEvery: pieces.trunk.every, ...estimatedFrom(pieces.trunk) }
          // CIV-5418 (CIV-5287 case 2): a line held to its best route carries its edge here too ("every 15 min until 12:31 AM").
          : (headline ?? work.headline)?.edge ? { edgeText: periodEdgeText((headline ?? work.headline)!.edge!), edgeEvery: (headline ?? work.headline)!.edge!.every, ...estimatedFrom((headline ?? work.headline)!.edge) }
          : (headline ?? work.headline)?.words ? { edgeText: (headline ?? work.headline)!.words! }
          : acrossWords && !mainRowWords ? { edgeText: acrossWords } : top != null ? { unevenTop: top } : low != null ? { unevenLow: low } : {}),
        hover: sharedRow?.hover ?? { directionId: group.dirId, ...stretchHover, sharedHeadway: trunkValue, isCore: true },
      };
      const rowOf = (d: ShapeProperties, i: number): CardRow => {
        const base = rows.find(r => r.feature === d);
        return base ?? {
          id: `${group.dirId}:piece${d.stretchIndex ?? i}:${(d.headsign ?? '').trim().toLowerCase()}`,
          dirId: group.dirId, feature: d, label: branchLabel(group, d, gi), originOnly: branchOriginOnly(group, d, gi), hover: rowHover(group.dirId, d.headsign, d.routeVariant), display: rowDisplay(d),
        };
      };
      const tailRows = slotFeatures.flatMap((d, i) => {
        const t = pieces.branches.get(d.stretchIndex ?? 0);
        if (!t) return rows.filter(r => r.feature === d);
        const row = rowOf(d, i);
        // A piece's reading counts every trip on that stretch, so it stands for the row only where all of the row's own trips run it
        // (stretchRowPeriods, as rowStretchReading has it), and never reads better than the row's own number today: a destination
        // that shares the stretch with another keeps its own wait, never the pooled one (overstating service is worse). A piece with no number
        // holds either way: the row's trips are a part of the piece's.
        const stands = d.stretchRowPeriods?.includes(period as PeriodKey) ?? false;
        return [{ ...row, display: (hoveredHour: number | null): CardRowDisplay => {
          const shown = row.display(hoveredHour);
          // CIV-4255: a row the map gives no colour value reads Irregular; the piece's number never stands in for it.
          if (shown.value.mapNoCadence) return shown;
          const today = shown.value.isLimited || shown.value.rowNoRegular ? null : shown.value.shownHeadway ?? shown.value.headway ?? null;
          if (t.t !== 'limited') {
            // #2088: a row the card had hidden for the period (#1115) and gets back here has no value of its own (TTC 304 Sunday AM "to Dundas West"
            // showed no figure), so it reads its piece, as a row the piece stands for does.
            if (!stands && (shown.value.headway != null || shown.value.isLimited)) return shown;
            // Atlas Issue Response (CIV-1251, CIV-1411): a branch row keeps the wording and value rule the card's rows always had (its typical spacing,
            // the range, the gap form, its own from / until words); a piece's reading is its stretch's longest wait and never replaces them. Only the
            // source of the trips changes (the branch's own departures), not the words.
            // #2088 again (Centro Sy 20 weekday evening "to 20 James - Lamson"): a row with no value of its own reads its piece's reading.
            if (t.t === 'reading' && (shown.value.headway != null || shown.value.isLimited)) return shown;
            if (t.t === 'tail' && today != null && t.v < today) return shown;
          }
          // CIV-1959 (Ryan: any 3 or more evenly spaced trips get a number; Atlas Issue Response: a branch's own trips decide it, not the
          // piece's pooled list): a row whose own trips pass rule D keeps its own reading, with its from / until words, under a piece with no number.
          if (t.t === 'limited') {
            if (!shown.value.isLimited && !shown.value.rowNoRegular && rowOwnTripsEven(d, period)) return shown;
            // CIV-4425: a row already reading its own trips and their hours at the card's stop keeps them; the row's own reading
            // elsewhere never replaces them (NJ Transit 13T to Irvington Terminal via Clifton Commons, weekday midday: 2 trips, at
            // 11:54 AM and 12:54 PM, read "every 144 min").
            if (shown.value.isLimited && !shown.value.rowNoRegular && shown.value.edgeText != null) return shown;
            const ownT = rowOwnTreatment(d, period);
            if (ownT) { const own = branchRowValue(shown.value, ownT, ''); return { ...shown, value: own.value, limitedLabel: undefined, singleLine: true, valueEnd: false }; }
          }
          // A piece with no number reads and sits as any row with no number does (as rowDisplay has it).
          const own = branchRowValue(shown.value, t, stableColors ? keepLastWordsTogether(noRegularLabel) : noRegularLabel);
          const noNumber = t.t === 'limited';
          return { ...shown, value: own.value, limitedLabel: own.limitedLabel, singleLine: !(stableColors && noNumber), valueEnd: stableColors && noNumber, ...(noNumber ? {} : { pieceNumber: true as const }) };
        } }];
      });
      // #1636: a branch with no feature of its own gets a row named from where it ends ("to Tower Rd"), the words every branch row has. An origin leg
      // (one that comes before the trunk) is named from where it starts, in the existing "from A to B" form.
      // CIV-4956 (Ryan, 2026-12-10, picked 1; supersedes #1636's "only when the direction has no named branch row"): buses that start partway get
      // their own "from X" row even when the direction already has a branch row (Brampton 5 weekday evening: "from Gore Meadows CC" beside "to Bovaird West").
      const mainFeature = rows.find(r => r.feature.stretchRole === 'main')?.feature ?? group.directionFeatures?.[0] ?? rows[0]?.feature;
      const unnamedRows = mainFeature ? [...pieces.branches].filter(([index]) => !hasSlot(index)).sort(([a], [b]) => a - b).flatMap(([index, t]): CardRow[] => {
        const name = pieces.names.get(index);
        if (!name) return [];
        const d: ShapeProperties = { ...mainFeature, sharedStopRow: undefined, headsign: name.to ?? mainFeature.headsign, routeVariant: name.from ? `from ${name.from}` : undefined, stopOrder: startingLegStopOrder(index), stretchRole: 'tail', stretchIndex: index };
        const base = rowOf(d, index);
        // The existing origin form needs a row that starts elsewhere to count as a different origin: the direction's own rows,
        // which also let a leg to the same place as a row already there name only its origin (CIV-3805: GO LW "from West Harbour GO").
        const others = group.realTier.length > 0 ? group.realTier : [{ ...d, stopOrder: ['other'] }];
        const destination = destinationLabel(group, d, gi);
        const label = name.from ? rowLabelWithOrigin(destination, d, [d, ...others]) : base.label;
        const origin = name.from ? originOnlyLabel(destination, d, [d, ...others]) : null;
        // CIV-5564: the piece has no map line of its own; its trips ride the direction's main line, which the map lights for it.
        const hover = base.hover ? { ...base.hover, mapLine: { headsign: mainFeature.headsign ?? '', routeVariant: mainFeature.routeVariant ?? '' } } : null;
        return [{ ...base, borrowedFeature: true, hover, label, originOnly: origin ? { label: origin, destination } : undefined, id: `${group.dirId}:piece${index}:${(d.headsign ?? '').trim().toLowerCase()}`, display: (hoveredHour: number | null): CardRowDisplay => {
          const shown = base.display(hoveredHour);
          // CIV-5512 (CIV-4255's rule): where the map gives the direction no value, the piece's number doesn't stand in; the row reads
          // as one with no number (RTD 15 weekday PM peak "to Tower Rd" read "every 30" beside no map line).
          const piece = t.t !== 'limited' && mapGivesNoValue(d, period) ? { t: 'limited' as const } : t;
          const own = branchRowValue(shown.value, piece, stableColors ? keepLastWordsTogether(noRegularLabel) : noRegularLabel);
          const noNumber = piece.t === 'limited';
          return { ...shown, value: own.value, limitedLabel: own.limitedLabel, singleLine: !(stableColors && noNumber), valueEnd: stableColors && noNumber, ...(noNumber ? {} : { pieceNumber: true as const }) };
        } }];
      }) : [];
      // CIV-2018: a line whose words the card already has is left out, whatever it reads. Two rows "to X" with different numbers contradict each
      // other (RTD 31's "to Front Range Community College" read 61 and 67), so the row already there, or the first of two pieces, stands.
      // CIV-2030: a branch the card hid for the period (#1115) and that gets its line back here was left out of the period's rows when every
      // label was made, so a row to the same place didn't lead with its branch ID or origin (GO 15: "to Aldershot GO" twice, every 59 and every 60).
      // The labels are made again against the rows the card now shows.
      const restored = tailRows.map(r => r.feature).filter(d => !group.realTier.includes(d));
      const shownTier = restored.length > 0 ? { ...group, realTier: [...group.realTier, ...restored] } : null;
      const relabel = (r: CardRow): CardRow => (shownTier ? { ...r, label: branchLabel(shownTier, r.feature, gi), originOnly: branchOriginOnly(shownTier, r.feature, gi) } : r);
      const kept = [...rows.filter(r => r.feature.stretchRole !== 'tail'), ...tailRows].map(relabel);
      const seen = new Set(kept.map(r => r.label));
      finalRows = [...kept, ...unnamedRows.filter(r => { if (seen.has(r.label)) return false; seen.add(r.label); return true; })];
      // CIV-3965: a branch piece the card gives back a row makes the direction branch after all; still one row, no line.
      if (noLineForOneRow(group) && finalRows.length <= 1) shared = null;
    }
    // #2087: a direction whose rows all drop out of the period while its trunk still has a reading (OC Transpo 62 weekday AM westbound: its one
    // drawn branch has no trips, the trunk runs every 29) read "No trips from 6–9 AM". It keeps the trunk line instead, as any direction with pieces does.
    let trunkOnly = false;
    if (finalRows.length === 0 && !shared && !pieces && branchReadings && stretchMode && !nightView) {
      const t = directionPieceTreatments(group.directionFeatures, period)?.trunk;
      if (t) {
        shared = {
          label: SHARED_STRETCH_LABEL,
          headway: t.v,
          ...(t.t === 'tail' ? { edgeText: tailText(t), edgeEvery: t.every, ...estimatedFrom(t) } : {}),
          hover: sharedRow?.hover ?? { directionId: group.dirId, ...stretchHover, sharedHeadway: t.v, isCore: true },
        };
        trunkOnly = true;
      }
    }
    // CIV-3911 (Ryan, 2026-12-03, "1"): a main row never repeats the Shared stretch line's words. Where it shows the very same words, it is
    // read again from its own buses (OC Transpo 40 to Elmvale, weekday PM: "every 31 min, with one 59 min gap", not the line's every 15).
    if (!nightView) shared = withSharedStopLine(shared, group.directionFeatures ?? group.realTier, period);
    if (shared?.edgeText && stretchValues) {
      const lineWords = shared.edgeText;
      finalRows = finalRows.map(row => (row.night || row.feature.stretchRole !== 'main' ? row : { ...row, display: (hoveredHour: number | null): CardRowDisplay => {
        const shown = row.display(hoveredHour);
        if (shown.value.edgeText !== lineWords) return shown;
        ownWordsUnderShared.add(row.feature);
        try { return row.display(hoveredHour); } finally { ownWordsUnderShared.delete(row.feature); }
      } }));
    }

    const fixes = fixesFor(finalRows);
    if (fixes.size > 0) finalRows = finalRows.flatMap(row => { const fix = fixes.get(row.feature); return fix ? mendBorrowedRow(group, gi, row, fix, finalRows) : [row]; });

    // With one row left at the Shared stretch line's number, the line says nothing the row doesn't.
    const loneRow = finalRows.length === 1 && [...fixes.values()].some(f => f.fix === 'leave') ? finalRows[0].display(null).value : null;
    if (shared && loneRow && !loneRow.isLimited && !loneRow.rowNoRegular && loneRow.headway === shared.headway) shared = null;

    // CIV-6820: a direction's only row that still says the line's very words needs no line.
    if (shared?.edgeText && stretchValues && group.realTier.length === 1 && finalRows.length === 1 && finalRows[0].feature.stretchRole === 'main'
      && !finalRows[0].night && finalRows[0].display(null).value.edgeText === shared.edgeText) shared = null;

    // CIV-6968 (Ryan's CIV-2171: no card names a gap over an hour): the line reads "Irregular", as a destination row does (CTtransit 278
    // weekday midday read "every 35 min, with one 257 min gap"). It stays above a row with a figure too: that row leaves buses out, and
    // the line is the only place the card has them (CIV-6820).
    if (shared && sharedGap && shared.edgeText === headwayPeriodShape(sharedGap) && sharedGap.gap > PERIOD_COVERAGE_MAX_HEADWAY) {
      const { edgeText: _gapWords, ...line } = shared;
      shared = { ...line, irregular: { word: noRegularLabel, longestWait: sharedGap.gap } };
    }

    const realHeadsignKeys = new Set(
      group.realTier.map(d => (d.headsign ?? '').trim().toLowerCase()).filter(Boolean),
    );
    const exclusiveSpans = (() => {
      const seen = new Set<string>();
      return group.span.filter(d => {
        const key = (d.headsign ?? '').trim().toLowerCase() || `__dir-${group.dirId}`;
        if (realHeadsignKeys.has((d.headsign ?? '').trim().toLowerCase()) || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    })();
    // Span-only branches use the same limited row whether or not the irregular-service
    // filter is on: the filter hides them from the map, not from the route's own card.
    const spanTrips = exclusiveSpans.map(d => (nightView ? undefined : spanRowTrips(d, period, group.span)));
    const spanRows: CardSpanRow[] = exclusiveSpans.length === 1 || spanTrips.every(Boolean)
      ? exclusiveSpans.map((d, i) => ({ label: branchLabel(group, d, gi), feature: d, hover: rowHover(group.dirId, d.headsign, d.routeVariant), ...(spanTrips[i] ? { trips: spanTrips[i] } : {}) }))
      : exclusiveSpans.length > 1 ? [{ label: exclusiveSpans.map(d => branchLabel(group, d, gi)).filter(Boolean).join(' · '), hover: null }] : [];

    const named = stretchNames(group, [...finalRows.map(r => r.feature), ...group.span]);
    const sharedRowDrawn = shared && {
      ...withPartOfRoute(shared, group, period), label: named.label,
      ...(named.headsigns.length ? { hover: { ...shared.hover, headsigns: [...new Set([...(shared.hover.headsigns ?? []), ...named.headsigns])] } } : {}),
    };
    return {
      source: group,
      dirId: group.dirId,
      boundLabel: group.boundLabel,
      shared: sharedRowDrawn && dimmedStretch(group, sharedRowDrawn),
      onlySharedPasses,
      rows: shortenUnderSameDestination(finalRows),
      ...(fixes.size > 0 ? { mended: true as const, borrowed: [...fixes].filter(([, f]) => f.fix === 'leave' || f.fix === 'names').flatMap(([d, f]) => (f.fix === 'names' ? [d, ...f.to] : [d])) } : {}),
      spanRows,
      hasVisibleRows: groupHasCoreSummary || pieces != null || trunkOnly || group.realTier.length > 0 || exclusiveSpans.length > 0,
    };
  };
  // A direction whose stretch features have no row in the period reads its piece readings only where it would otherwise
  // say "No trips" (TTC 304 Sunday AM eastbound read "No trips from 6–9 AM" while its pieces run every 6).
  const builtGroups: CardGroup[] = displayGroups.map((group, gi) => {
    const built = buildGroup(group, gi);
    if (built.hasVisibleRows || !group.idleStretchFeatures) return built;
    // CIV-3886: this reading is the card's own; the stamped headline (directionReadings) is for the direction's groups as
    // built, where it has no rows in the period, so it is not read here (MBTA 33, TTC 304 Sunday AM).
    const read = buildGroup({ ...group, directionFeatures: group.idleStretchFeatures }, gi, false);
    return read.hasVisibleRows ? { ...read, source: group } : built;
  });
  const { groups: wordedRows, worded } = partWeekRowsWorded(builtGroups, period, limitedWord);
  const shownGroups = hasPeriodService || worded ? noTripsInPeriodGroups(wordedRows, period) : wordedRows;
  // CIV-5144 (Ryan, 2026-12-11, picked 1, "1"): a row with no trips of its own in the period, which would show an empty figure, is
  // hidden (Yakima 2 "to City Hall", a short trip from 6:00 to 6:45 AM on weekdays, at midday and PM peak). A direction left with
  // nothing to show reads as any direction with no rows in the period does.
  const visibleGroups = shownGroups.map(g => {
    const hidden = g.rows.filter(row => !row.night && rowHasNoOwnTrips(row.feature, period) && rowShowsNothing(row.display(null).value));
    if (hidden.length === 0) return g;
    const rows = g.rows.filter(row => !hidden.includes(row));
    return { ...g, rows, hasVisibleRows: g.hasVisibleRows && (rows.length > 0 || g.shared != null || g.spanRows.length > 0) };
  });
  // CIV-6775: the Shared stretch line above rows that say their trips, with a word in place of a figure.
  const withStretchWord = (said: CardGroup, word: string, trips?: StretchTripHours): CardGroup => {
    const group = said.source;
    const { label, headsigns } = stretchNames(group, said.rows.map(row => row.feature));
    const lit = mainStretchHover(group.directionFeatures ?? group.realTier, group.realTier);
    return { ...said, shared: dimmedStretch(group, {
      label, headway: HEADWAY_NO_SERVICE_FROM, irregular: { word, trips },
      hover: { directionId: said.dirId, ...lit, headsigns: [...new Set([...(lit?.headsigns ?? []), ...headsigns])], sharedHeadway: HEADWAY_NO_SERVICE_FROM, isCore: true },
    }) };
  };
  // CIV-6775 (Strategy, 2026-12-23): a filled-in row says only its own buses. Where the stretch has more than the rows say, the line above says
  // the stretch's, and rows with the same name and trips show once (IndiGO 6 to Walmart, weekday PM peak: 2 trips, under the stretch's 4). A
  // card that has no such line for one row (CIV-3965) reads as before.
  const withOwnTrips = (said: CardGroup): CardGroup => {
    // Nor where the stretch's count holds boats that only arrive there (BC Ferries Southern Gulf Islands, Saturday midday: 2 call, 1 leaves).
    if (hasNoStretchLine(input.routeShortName, said.rows[0]?.feature, period) || noLineForOneRow(said.source) || (period !== 'all' && countsArrivals(directions.filter(d => dirIdNum(d.directionId) === dirIdNum(said.dirId)), period))) return said;
    const stretches: TripWords[] = [];
    const rows = said.rows.map(row => {
      const own = 'unnamed' in row ? undefined : ownTripsOfFilledRow(row.feature, period, noRegularLabel);
      if (!own) return row;
      stretches.push(keptRowTrips(row.feature, period, noRegularLabel));
      return keptRow(row, period, noRegularLabel, own);
    });
    if (stretches.length === 0) return said;
    const stretch = stretches.reduce((most, one) => ((one.trips ?? 0) > (most.trips ?? 0) ? one : most));
    const shown = (row: CardRow) => `${row.label}|${row.display(null).limitedLabel}`;
    const once = { ...said, rows: rows.filter((row, i) => rows.findIndex(other => shown(other) === shown(row)) === i) };
    const saidTrips = totalDepartures(once.rows.map(row => row.display(null).value.tripCount ?? 0));
    return (stretch.trips ?? 0) > saidTrips ? withStretchWord(once, stretch.words, { hours: stretch.hours }) : once;
  };
  // CIV-6218 (#1883): a direction with a trip in the period never reads "No trips". Where it has nothing to show, it reads its stretch's
  // figure, else its trips and the hours they run in ("11 trips from 9–10 AM and 1–3 PM"), the words a kept row has (CIV-3676).
  // CIV-7057: the directions whose only rows are buses that set off; a figure read from a start or end comes first (below).
  const setOffDirs = new Set<number>();
  const bare = (gi: number) => (group: RouteCardDirectionGroup) => buildGroup(group, gi, false, false);
  const setOffGroup = (source: RouteCardDirectionGroup, gi: number, on?: CardGroup): CardGroup | null =>
    setOffCardGroup(source, settingOff(source), bare(gi), period, noRegularLabel, on, setOffDirs);
  const filledFirst = nightView ? visibleGroups : visibleGroups.map((g, gi) => {
    const tripsRow = tripsOnly.get(g.dirId);
    // CIV-7056: the one direction kept on such a card has no heading to say which way it goes, so its line names its destination (CATS 3).
    // The same beside a direction added for the buses that set off, so it still says where it goes (CATS 3, Sunday 6-9 AM: "to Inbound").
    const lone = (oneKept || directionGroups.some(o => o.dirId !== g.dirId && settingOff(o).length > 0)) && g.shared && g.rows.length === 0 && g.spanRows.length === 0 ? runningRowsOf(g.source, directions, period) : [];
    const fillIn = (realTier: ShapeProperties[], mendBorrowed = true) => buildGroup({ ...g.source, realTier, span: [] }, gi, false, mendBorrowed).rows;
    if (lone.length === 1 && lone[0].headsign) return { ...g, shared: { ...g.shared!, label: destinationLabel(g.source, lone[0], gi), standsFor: fillIn(lone)[0] } };
    if (!tripsRow && g.hasVisibleRows) return g;
    const filled = (rows: CardRow[]): CardGroup => ({ ...g, shared: null, onlySharedPasses: false, rows, spanRows: [], hasVisibleRows: true, filledIn: true });
    const main = tripsRow ? null : stretchReadRowOf(g.source, directions, period);
    const read = main ? fillIn([main]).filter(row => !rowShowsNothing(row.display(null).value)) : [];
    if (read.length > 0) return filled(read);
    const setOff = setOffGroup(g.source, gi, g);
    if (setOff) return setOff;
    const kept = fillIn(tripsRow?.realTier ?? runningRowsOf(g.source, directions, period), false).map(row => (rowHasNoOwnTrips(row.feature, period)
      // Its trips run under another sign, so the direction's own hours count and no destination is named.
      ? { ...keptRow(row, period, noRegularLabel), label: '', originOnly: undefined, unnamed: true as const }
      : keptRow(row, period, noRegularLabel)));
    // A row whose trips all miss the map's stop in the period has none to count; it stays only where no other row has any.
    const counted = kept.filter(row => row.display(null).limitedLabel !== noRegularLabel);
    return kept.length === 0 ? g : withOwnTrips(filled(counted.length > 0 ? counted : kept.slice(0, 1)));
  }).map((g, _i, all): CardGroup => (sameHeadway && partPeriodGroups.length === 0 && g.dirId !== directionGroups[0].dirId
    ? { ...g, broughtBack: true, ...(allLackHeadsigns || all.some(x => !x.hasVisibleRows) ? { added: true as const } : {}) } : g));
  const noLineBefore = setOffDirs.size > 0 && tripsOnly.size === 0 && !visibleGroups.some(g => g.hasVisibleRows);
  const filledGroups = !noLineBefore ? filledFirst : filledFirst.map((g, gi): CardGroup => {
    if (setOffDirs.has(g.dirId)) return g;
    const passing = runningRowsOf(g.source, directions, period).reduce((sum, d) => sum + ownTripsInPeriod(d, period as PeriodKey), 0);
    opened.add(g.dirId);
    if (settingOff(g.source).reduce((sum, row) => sum + row.trips, 0) > passing) return setOffGroup(g.source, gi, g) ?? g;
    opened.delete(g.dirId);
    return g;
  });
  // CIV-6855: a card with no figure and no row but "Irregular" names, where the list gives a figure, keeps a row for each direction it is read from.
  // The map's marks read the card without them (CIV-7064 draws those lines), and so does the stop card's
  // line for a route with no number at the stop (stretchValues: TTC 320 late, "4 trips from 1-2 AM").
  const emptyCard = !nightView && !input.forMap && stretchValues && !filledGroups.some(g => !setOffDirs.has(g.dirId) && (g.shared != null || g.rows.length > 0)) && routePartwayEdge(directions, period) != null;
  const edgeRowsOf = (g: RouteCardDirectionGroup, gi: number) => edgeCardGroup(g, directions.filter(d => dirIdNum(d.directionId) === dirIdNum(g.dirId)), bare(gi), period, noRegularLabel);
  const edgeGroups = !emptyCard ? [] : directionGroups.flatMap((g, gi): CardGroup[] => {
    const read = edgeRowsOf(g, gi);
    if (read) return [read];
    const filled = filledGroups.filter(f => f.dirId === g.dirId && f.hasVisibleRows);
    if (filled.length > 0 && (setOffDirs.has(g.dirId) || directionRunsIn(directions.filter(d => dirIdNum(d.directionId) === dirIdNum(g.dirId)), period))) return filled;
    // On a card with no lines before, the other direction has none to keep (TTC 320 northbound, weekday late: 3 buses from 1:49 AM).
    const setOff = setOffGroup(g, gi);
    return setOff ? [setOff] : [];
  });
  // CIV-7057: the same row for one direction left with "Irregular" beside a direction that has a row of its own (NJ Transit 133 weekday PM southbound).
  const oneDirection = cardItself && !nightView && !input.forMap && stretchValues && !emptyCard;
  const withEdgeRows = !oneDirection ? filledGroups : filledGroups.map(f => {
    const gi = !setOffDirs.has(f.dirId) && (f.shared != null || f.rows.length > 0) ? -1 : directionGroups.findIndex(g => g.dirId === f.dirId);
    return (gi >= 0 && !startsLate(directions.filter(d => dirIdNum(d.directionId) === dirIdNum(f.dirId)), period) && edgeRowsOf(directionGroups[gi], gi)) || f;
  });
  const readsEdge = edgeGroups.some(g => g.readsEdge);
  // The words for a stretch's 1 to 3 trips, counted at the stop all its buses leave from (stretchTripCount); "Irregular" where that stop has 4 or more.
  const stretchTripsWord = (group: CardGroup, byHour: Record<string, number>, at: PeriodKey, atMapStop: number): { word: string; trips?: StretchTripHours } | null => {
    const inDirection = directions.filter(d => dirIdNum(d.directionId) === dirIdNum(group.dirId));
    const trips = stretchTripCount(inDirection, at, atMapStop);
    if (trips == null || trips >= MIN_CARD_ROW_DEPARTURES) return trips == null ? null : { word: noRegularLabel };
    if (trips !== atMapStop || countsArrivals(inDirection, at)) return { word: tripsByHourWords({}, at, noRegularLabel, trips), trips: {} };
    const word = tripsInHours(byHour, at);
    return word == null ? null : { word, trips: { hours: periodTripRanges([{ departuresByHour: byHour }], PERIOD_MINUTES[at].start / 60, PERIOD_MINUTES[at].end / 60) } };
  };
  // CIV-6775 (Strategy, 2026-12-23): where every row says its trips, but more buses run on the stretch than they add up to, the card says so
  // above them: "Shared stretch: Irregular" from 4 buses (NJ Transit 163S, weekday late: "2 trips" of 6). OC Transpo's cards show it only in a direction that branches (CIV-3965).
  const withIrregularStretch = (said: CardGroup, before: CardGroup): CardGroup => {
    if (period === 'all' || period === 'overnight' || said.shared || said.rows.length === 0) return said;
    const trips = said.rows.map(row => row.display(null).value.tripCount);
    if (trips.some(count => count == null)) return said;
    const onStretch = directionStretch(said.rows[0].feature)?.departuresByHour;
    const buses = Math.max(...(onStretch ? [onStretch] : said.rows.map(row => row.feature.departuresByHour ?? {}))
      .map(byHour => ownDeparturesInPeriod(byHour as Record<string, number>, period)));
    if (buses <= totalDepartures(trips.map(count => count!))) return said;
    // Of 2 or 3 buses the line says the stretch's trips, never leaving out the buses no row says (Dayton 43 to Downtown, weekday evening: "1 trip" of 3).
    // None where the rows run every bus of its day: what they leave out is only a bus passing the stretch's stop in another part of the day (Marin 68).
    if (buses < MIN_CARD_ROW_DEPARTURES && rowsRunWholeStretch(said.rows.map(row => row.feature), directions, onStretch, period)) return said;
    const word = buses < MIN_CARD_ROW_DEPARTURES ? onStretch && stretchTripsWord(said, onStretch as Record<string, number>, period, buses) : { word: noRegularLabel };
    // Where the stretch's trips can't be told, or nobody can board at its stop (the Hingham/Hull ferry, weekday 7-11 PM), the card reads as before.
    if (!word || stretchStopOnlyDropsOff(directions.filter(d => dirIdNum(d.directionId) === dirIdNum(said.dirId)))) return asBefore(before);
    return noLineForOneRow(said.source) ? asBefore(before) : withStretchWord(said, word.word, word.trips);
  };
  // CIV-6775 (Strategy, 2026-12-23): a line over an hour, there only because the row that gave its number no longer does, from 1 to 3 buses:
  // none where a row says every bus (NFTA 16 to McKinley Mall, Sunday evening: 3, "every 94"), else the stretch's trips. With a start or end
  // time it keeps its figure (CIV-4873), unless that is over an hour and a row says every bus (VVTA 64, weekday evening: 3 of 3, every 69).
  const withStretchTrips = (said: CardGroup, before: CardGroup): CardGroup => {
    const line = said.shared;
    if (!line || line.irregular || line.headway <= PERIOD_COVERAGE_MAX_HEADWAY || period === 'all' || period === 'overnight') return said;
    const byHour = said.rows.length > 0 ? directionStretch(said.rows[0].feature)?.departuresByHour as Record<string, number> | undefined : undefined;
    const buses = byHour ? ownDeparturesInPeriod(byHour, period) : 0;
    // Or from buses some of which only arrive there: a wait between no two boats (BC Ferries 12422, Saturday PM peak).
    if (buses >= MIN_CARD_ROW_DEPARTURES && countsArrivals(directions.filter(d => dirIdNum(d.directionId) === dirIdNum(said.dirId)), period) && !asBefore(before).shared) return asBefore(before);
    if (!byHour || buses < 1 || buses >= MIN_CARD_ROW_DEPARTURES) return said;
    const saysAll = said.rows.some(row => (row.display(null).value.tripCount ?? 0) >= buses);
    if (line.edgeText) return saysAll && (line.edgeEvery ?? line.headway) > PERIOD_COVERAGE_MAX_HEADWAY ? { ...said, shared: null } : said;
    const gaveNumber = said.rows.some(row => {
      if (row.feature.stretchRole !== 'main' || row.feature.withoutTripWords) return false;
      const { isLimited, headwayLabel, trunkHeadway, headway } = rowDisplay({ ...row.feature, withoutTripWords: true })(null).value;
      return !isLimited && !headwayLabel && (trunkHeadway ?? headway) === line.headway;
    });
    if (!gaveNumber) return said;
    if (saysAll) return { ...said, shared: null };
    const word = stretchTripsWord(said, byHour, period, buses);
    if (!word) return asBefore(before);
    const worded: CardSharedRow = { ...line, irregular: word };
    delete worded.unevenLow;
    delete worded.unevenTop;
    return { ...said, shared: worded };
  };
  // Where the stretch's trips can't be told, the direction reads as before the 4-trip rule (NJ Transit 551 to Atlantic City, Saturday AM peak: "every 61 min").
  let earlier: CardGroup[] | undefined;
  const asBefore = (g: CardGroup): CardGroup => {
    if (directions.every(d => d.withoutTripWords)) return g;
    if (!earlier) {
      const marked = new Map<ShapeProperties, ShapeProperties>();
      const mark = (d: ShapeProperties): ShapeProperties => {
        if (!marked.has(d)) marked.set(d, copyAsBefore(d));
        return marked.get(d)!;
      };
      earlier = buildRouteCardModel({ ...input, earlierRows: true, directions: directions.map(mark), directionGroups: directionGroups.map(group => ({
        ...group, realTier: group.realTier.map(mark), span: group.span.map(mark), directionFeatures: group.directionFeatures?.map(mark),
        idleStretchFeatures: group.idleStretchFeatures?.map(mark), pooledMain: group.pooledMain && { ...group.pooledMain, feature: mark(group.pooledMain.feature) },
      })) }, oneKept).groups;
    }
    return earlier.find(group => group.dirId === g.dirId) ?? g;
  };
  // CIV-6855's rows are left alone: each gives its own trips already, or a start or end time with a wait of an hour or less.
  const groups = (readsEdge ? edgeGroups : nightView ? withEdgeRows : withEdgeRows.map(g => hasNoStretchLine(input.routeShortName, g.rows[0]?.feature, period) ? { ...asBefore(g), shared: null } : withStretchTrips(withIrregularStretch(
    { ...g, rows: g.rows.map(row => row.setOff ? row : saysFewTrips(row, g.source.pooledMain?.feature, period, stableColors ? keepLastWordsTogether(noRegularLabel) : noRegularLabel)) }, g), g)).map(g => g.shared && (hasUnevenLine(g.rows.map(row => row.feature), period) || countsOtherRoutesBuses(input.routeShortName, g.rows.map(row => row.feature), period, directions)) ? { ...g, shared: null } : g)
      .map(g => g.shared && hidesQuietEdge(g.shared, g.rows[0]?.feature, period) && (stampedHeadline(g.source, period, input) === null || !asBefore(g).shared) ? { ...asBefore(g), shared: null } : g))
    .map(g => ({ ...g, rows: withSharedStopRows(g.rows, period) })).map(g => (directions.every(d => d.withoutTripWords) ? g : { ...g, rows: withoutSplitPathCounts(g.rows, period, stableColors ? keepLastWordsTogether(noRegularLabel) : noRegularLabel) })).map(g => (readsEdge || nightView ? g : keepNamedRows(g, period, asBefore)));
  // CIV-7056: two unnamed directions with the same frequency each get a line, unless the second only repeats the first or has no buses of its
  // own in the period (#2060). A card that already showed both keeps both. asBefore's reading keeps every direction, or it finds none for one left out.
  if (!readsEdge && !directions.every(d => d.withoutTripWords) && sameHeadway && partPeriodGroups.length === 0 && (allLackHeadsigns || groups.some(g => !g.hasVisibleRows))) {
    const kept = directionsWithOwnLine(groups, directions, period, routePartwayEdge(directions, period) != null);
    // Whether the route runs in the period is still read from both: King County 43 Saturday late read "no trips" under its 3 trips.
    if (kept.length < groups.length) {
      const own = buildRouteCardModel({ ...input, directionGroups: directionGroups.filter(g => kept.some(k => k.dirId === g.dirId)) }, true);
      // Nor under a line the card had none of before (Santa Barbara 25 weekday evening: "4 trips from 7–11 PM", its other direction has none).
      const newLine = !hasPeriodService && !hasPartialPeriodService && !groups[0].hasVisibleRows && own.groups.some(g => g.hasVisibleRows);
      return { ...own, hasPeriodService: own.hasPeriodService || hasPeriodService || newLine, hasPartialPeriodService: hasPartialPeriodService && !own.hasPeriodService, doesNotRun: own.doesNotRun && doesNotRun };
    }
  }

  // #1230: the issue report states what the card shows, row by row, read from the same groups and rows (it used to
  // recompute its own values: TTC 100 AM read "every 32" beside the card's "Shared stretch every 5").
  const reportServiceLines = groups.flatMap((group, gi) => {
    const section = showDirectionSections && group.boundLabel ? [`${group.boundLabel}:`] : [];
    const lines = cardGroupLines(group, gi, limitedWord);
    const shared = lines.filter(l => l.shared).map(l => `- ${l.label} ${l.value}`);
    return [...section, ...shared, ...lines.filter(l => !l.shared).map(l => `- ${l.label}: ${l.value}`)];
  });

  // CIV-1199 (one calculation per fact): the numbers the rows show, read from the shown rows like the issue report above,
  // so the part-period notice never names a number no row shows (Metro Transit 10 Saturday late read "every 26 min"
  // beside its one row's "every 31 min, with one 56 min gap").
  const rowHeadways = groups.flatMap(g => g.rows)
    .map(row => (row.night ? null : row.display(null).value))
    .map(value => (value && !value.isLimited ? value.shownHeadway ?? value.headway : null))
    .filter((h): h is number => typeof h === 'number');

  // CIV-7057: a direction added beside one that names no destination leaves no heading empty (Brampton 502, Sunday 6-9 AM: "every 20 min from 8:05 AM").
  const addedUnnamed = setOffDirs.size > 0 && groups.every(g => g.rows.every(row => !row.label));
  return {
    stretchMode, contract, allDay, noRegularService, noRegularLabel, limitedWord, hasPeriodService: hasPeriodService || readsEdge, hasPartialPeriodService: hasPartialPeriodService && !readsEdge,
    unevenGap: () => unevenPeriodMaxGap(directionGroups, period),
    primaryMultiBranch, activeRangeDirections, doesNotRun: doesNotRun && !readsEdge, ...(readsEdge && (!hasPeriodService || doesNotRun) ? { hadHoursLine: true as const } : {}), unnamedRows: sameHeadway || oneKept || addedUnnamed, displayGroups: readsEdge ? edgeGroups.map(g => g.source) : setOffDirs.size === 0 ? displayGroups : displayGroups.map(g => (setOffDirs.has(g.dirId) ? { ...g, wholeStretchBars: true as const } : g)),
    showDirectionSections: readsEdge ? shouldShowDirectionSections(edgeGroups.map(g => g.source)) : showDirectionSections, groups, rowHeadways, reportServiceLines,
  };
}
