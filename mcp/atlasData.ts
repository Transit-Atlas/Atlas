/**
 * CIV-1650: the data behind the private local Atlas MCP server (mcp/atlas-mcp.ts). Reads Atlas's own processed
 * per-agency route files from disk and answers with the map's numbers, computed by the map's own shared functions
 * (routeListFilterDisplay, routeListDisplay, routeRuns, frequencyChange), never re-derived here. Read-only: nothing is
 * fetched or written.
 *
 * Where the route files come from, first match wins (ATLAS_MCP_DATA_DIR overrides both):
 * - tmp/agency-pages-cache/<releaseId>/<slug>.json: a published release, cached by build-agency-page-summaries.ts;
 * - tmp/process-preview/<slug>/<slug>.json: a local `npm run process -- --dry-run` of the agency.
 * Public agencies only (public/data/catalog-public.json): a beta-only or unlaunched agency is never answered.
 */

export { currentStore, forget, useStore } from './atlasData/state';
export { dayNamedRoute, findRouteOn, similarRouteOn } from './atlasData/routeThatDay';
export { agencyNoServiceNote, CLOSEST_NAMES_SHOWN, closestNamesIn, closestRouteNames, closestStopNames, daysOfRoute, noStopAnswer, notInHolidayWeekNote, otherDaysNote, routeNoServiceNote, routeNotFoundNote } from './atlasData/closestNames';
export { AgencyChoiceError, SERVICE_OPERATORS, agenciesMatching, agencyNotOnThisServer, availableAgencies, closestAgencies, foundByPlace, agenciesCalled, coveredAgencies, creditsFor, excludedAgencies, excludedAgencyNote, excludedCatalog, findAgency, otherNames, searchAliases, withoutAccents, hasEveryWord, hasWholeWords, hasWordsAt, heldNamed, noAgencyMatching, notOnThisServerNote, operatorNamed, parentNamed, publicAgencies, timeZoneOf, catalogNamesIn } from './atlasData/catalog';
export { type AgencyEntry, ROUTES_IN_OTHER_FILES, type RouteRows, runsRouteNamed, allNightServiceOf, daysRunningEveryHour, entryRoutesMeeting, figurePasses, failingStandardRow, hasPeriodWait, hasTripIn, findAgencyEntry, findRoute, routeAskedByOwnName, leftOutByRule, letterVariants, otherExactMatches, parseDay, parsePeriod, routeIdNames, routeInOtherFileNote, routeList, routeWithRows, routeStandards, periodsForSpan, routesMeeting, routesOn, runsOneDirection, sameNameRoutes, summarize } from './atlasData/routes';
export { allNightRoutesByHours, routesByHours } from './atlasData/routesByHours';
export { weekdayDaysField } from './atlasData/weekdayDays';
export { allNightService, isNightRoute, runsThroughNight } from './atlasData/night';
export { figureMeets } from './atlasData/listWaits';
export { minutesInShownText, nextMorningStarts, edgeBehindWait, edgeOnlyInCards, edgeWait, exactFirstMinutes, gradeSlowerThanCardLines, periodFigure, periodForAnswer, periodScheduleFirst, scheduleRow, scheduleInPeriod, serviceClock, serviceClockMinutes, serviceHourRange, serviceSpan, startsOfDay, shownMeets, someTripsText, waitAboveShown, waitBelowShown, shorterTrips, shorterTripsOf, withoutListedTrips, withDirectionFirsts, withFullRouteFirst, spanFrom, withTimetableFirst, withTimetableLast } from './atlasData/figures';
export { dayStartHas, parseClock, periodsIn, serviceNightClock, startsInWindow, windowHas } from './atlasData/timeWindows';
export { HOURLY_NOTE, branchGroupKey, cardDirectionContext, branchesOf, continuesToForPattern, endOfRows, hourlyFrequency, rowDayTrips, rowEndStop, stopCount, stopsInOrderOf, stopNameOfRows, stopParentOfRows, stopsOf } from './atlasData/branches';
export { CORNER_MAX_APART_M, cornerSeeds, matchStopPlace, routeStopsNearest, matchForRoute, placeStops, routesNear, stopCardGaps, stopCardGapsAt, stopFrequency, stopsNamed, routeEstimatedTimes } from './atlasData/stopsNear';
export { agenciesNear, agencyPlacesOf, namesStopInCity, otherAgenciesAlong, stopInCity } from './atlasData/agenciesNear';
export { RAIL_MODE_LABELS, agenciesRunningRoute, agenciesWithRouteName, lineRunsRoute, agencyIndex, kindOfAgency, modesMaybeRun, labelsOf, rankAgencies, rankAgencyOf, rankLabels, rankWaitPasses, rankWaitReading, rankWaitRuns, rankWaitValue, rankWaits, routeLongNames, routeNameLine, routeNameLinesOf, waitsOf } from './atlasData/ranking';
export { hasHistory, historyNetwork, historyYearsOf, historyNow, historyRouteIndex, isDoubtfulHistoryFigure, networkYears, routeHistory } from './atlasData/history';
export { type BusesNeeded, busesNeeded, agencyBusesNeeded, comparedDaysOf, comparisonRoutes, frequencyChanges, pairedChanges, scheduleComparison } from './atlasData/studio';
export { type StoppedMatch, agenciesWithStoppedRoute, stoppedRouteIdNames, stoppedRouteMatches, stoppedRouteNote } from './atlasData/stoppedRoutes';
export { sameCountry } from '../shared/regionCountry';
export type { IndexedAgency, RouteSummary } from '../shared/mcpStore';
