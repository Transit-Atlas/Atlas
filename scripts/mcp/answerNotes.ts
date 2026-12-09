/**
 * CIV-4524: the Atlas Studio MCP's answer notes (the note, ...Note and howToRead fields its tools return), in one place,
 * as the site's words are in shared/noticeCopy (MCP-only, so it lives beside the tools). Every string is word for word what the tools sent before the move: a
 * wording change is a visible change and needs Ryan. The guard in scripts/mcp/answerNotesGuard.test.ts keeps new
 * notes from being typed inline in scripts/mcp.
 */
import { headwayEveryList, headwayOrBetter } from '../../shared/headwayText';
import { countOf } from '../../shared/overflowText';
import { STUDIO_TARGETS } from '../../shared/studioVehicles';
import { LIVE_STALE_SEC } from '../../shared/rules/live';
import { NIGHT_HOURS_LABEL } from '../../shared/nightService';

interface NamedRoute { name: string; mode: string }

const routeAndMode = (r: NamedRoute) => `${r.name} (${r.mode.toLowerCase()})`;

export const MCP_ANSWER_NOTES = {
  // list_agencies
  noRegion: (reg: string) => `Atlas has no agency in a state or province named "${reg}". Give its full name or its short form, such as "Ontario" or "ON".`,
  filterAgencies: 'Filter by name or city, region or country to list them.',
  noAgencyOfMode: (query: unknown, nearest: string, kind: string | null | undefined) => `No agency matches "${query}". The closest is ${nearest}${kind ? ` (a ${kind} agency in Atlas)` : ''}, and Atlas has none of the mode asked for there.`,
  agencyInRouteNames: (query: unknown, agencies: readonly string[]) => agencies.length === 1
    ? `No agency is named "${query}". It appears in route names at ${agencies[0]}, so it may be a service run by that agency.`
    : `No agency is named "${query}". It appears in route names at these agencies, so it may be a service run by one of them: ${agencies.join(', ')}.`,
  operatorRuns: (operator: string, members: readonly string[]) => `${operator} runs ${members.join(' and ')}; Atlas lists each as its own agency.`,
  firstAgenciesShown: 'First 40 shown; narrow the filter for the rest.',

  // find_route
  findRoute: 'Call the other tools with the agency and route exactly as listed here. When more than one could be meant, ask which.',

  // route_frequency
  branches: 'Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a "via" pattern that runs differently is its own row, as in hourly. startsAt names where its trips begin.',
  alsoNamed: (asked: unknown, others: readonly NamedRoute[], answer: NamedRoute) =>
    `"${asked}" also names ${others.map(routeAndMode).join(', ')}. This answer is ${routeAndMode(answer)}; say so, name the other, and offer it.`,
  sameName: (agency: string) => `Other ${agency} routes with the same name, often a night or express version on the same street. A rider on this street can use them too; combined_frequency between two stops counts them together.`,

  // routes_at_frequency
  shownSlower: (minutes: number) => `Not counted as ${headwayOrBetter(minutes)}: the map's every-${minutes} filter keeps these routes, but their route list shows "Irregular" or nothing that often. If you name them, give what "shown" says.`,
  noneMeeting: (minutes: number) => `No route meets ${headwayOrBetter(minutes)} in this part of the day. Say so, then give the most frequent route running (mostFrequentRunning) and how many routes run at all (routesRunningInPeriod of routesOnDay).`,
  leftOutByRule: (minutes: number) => `These routes' typical wait is ${headwayOrBetter(minutes)}, but some of their waits in this part of the day run longer, so the map's every-${minutes} filter leaves them out. Name them when you answer.`,

  // compare_agencies
  // #1409 (CIV-4538): an assistant said 2 of Brampton's 3 weekday routes stay on Sunday from the two counts; only 502 does.
  vs: 'Each agency\'s vs block is the same count on the vs day and part of the day; change is its routesMeeting minus the first. routesKept meet the bar on both, routesDropped only on the first, routesAdded only on the vs day and part of the day: say which routes stay from these lists, never from the counts.',
  sameAgency: (names: readonly string[], agency: string) => `${names.map(n => `"${n}"`).join(' and ')} are the same agency (${agency}), shown once.`,

  // service_amounts (CIV-4446: inService is interim wording; Editorial's one line replaces it)
  serviceAmountsNotBuilt: (agency: string) => `Atlas has not built service amounts for ${agency} yet: they come with its next schedule rebuild.`,
  inService: 'Trip-hours count scheduled time in service only. An agency\'s published revenue hours also include layover at the ends of the line, so they run higher; Atlas has no figure for layover or trips to and from the garage.',
  total: 'The agency total is the sum of the routes listed here; its span runs from the earliest first trip to the latest last trip.',
  notCounted: 'These routes are on the map that day but have no trips in Atlas\'s schedule, so they are not in the total.',
  km: 'tripsWithoutKm are trips with no shape to measure; their km is not in the figure.',

  // buses_needed
  nowDay: (day: string, figuresName: string) => `It's ${day} there now, but Atlas Studio's ${figuresName} are for a weekday.`,
  olderSchedule: (feed: string) => `These figures come from an older schedule file (${feed}) than the newest one on this Mac.`,
  targets: (vehicles: string) => `Atlas Studio works ${vehicles} out only for ${headwayEveryList(STUDIO_TARGETS, 'comma')} minutes. For any other frequency, say Atlas has no figure; don't work one out yourself.`,
  // CIV-4418 round 1 (B6): an assistant added Kingston's routes one by one and called the sum Atlas's.
  busesHowToRead: (vehicles: string) => `Every count here is of ${vehicles}; the field names say "Buses" for every mode. 'scheduledNow' is ${vehicles} on these routes at the middle of the period; 'neededAtCurrentFrequency' is ${vehicles} needed at each pattern's own frequency (running time plus layover, divided by the minutes between ${vehicles}, rounded up once for the group). Where branches share a middle section, a target is for that middle, and its trips go to the branches in their current shares ('WithBranchesEven' splits them evenly). Trips to and from the garage are not in schedules and not counted. 'runningMinutesAllPatterns' and 'layoverMinutesAllPatterns' add up every direction and branch of the group (short turns left out), so they are not one round trip: never divide them by a frequency to check or replace a count. Atlas gives no total across groups: asked to add them up, count each group once (routes listed together in routesSharingBuses share the same ${vehicles}, so never add them route by route) and say the total is your sum, not an Atlas figure.`,

  // CIV-4501 (CIV-4418 rounds 1-2: B6, F44, P17, M6): an assistant's own sum, ratio or walking time was given as Atlas's.
  ownFigure: (atlasGives: string) => `${atlasGives} Any sum, ratio, share or time you work out from these is yours: say so in the same sentence ("by my count", "my estimate"), never as Atlas's figure.`,
  ownFigureNear: 'Atlas gives distances in metres, not walking times.',
  ownFigureAgencies: "Atlas gives each agency's own count, not totals or ratios across agencies.",
  ownFigureRoutes: "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another.",

  // routes_near
  noPlaceMatch: 'No stop name matches every part of that place. Try a station or a street name as the stops are named.',

  // stop_frequency
  giveStop: 'Give a stop name or corner (stop), or one stop\'s ID (stop_id).',
  stopIdNotFound: (agency: string, stopId: string | null) => `${agency} has no stop with ID ${stopId}. Ask by the stop's name instead.`,
  severalStops: 'Several stops match. Ask which one is meant, or call again with one of these names exactly.',
  noStopMatch: 'No stop name matches every part of that. Try the stop as the agency names it, or a corner.',
  routeNotHere: (wanted: string | null, name: string, servingHere: readonly string[]) => `Route ${wanted} doesn't stop at ${name}${servingHere.length === 1 ? `; the route that does is ${servingHere[0]}` : servingHere.length ? `; the routes that do are ${servingHere.join(', ')}` : ''}. Atlas gives no figure for ${wanted} here: say it doesn't stop here, and give no other route's figure as ${wanted}'s.`,

  // route_history and network_history
  noHistory: "Atlas's History has no data for this agency.",
  noHistoryRoute: (routes: number | undefined, route: unknown) => routes == null
    ? `Atlas's History has no route matching "${route}" for this agency.`
    : `Atlas's History has ${countOf(routes, 'route')} for this agency, none matching "${route}".`,
  // #1951: the note gave a cause (the edge-of-period rule) that didn't hold for TTC 504 Late, which runs every 10 until 2 AM.
  routeHistory: 'Each schedule is one Atlas kept from that time; a part of the day with no figure is left out. Older schedules may lack weekend figures. A History figure for the current schedule can differ from route_frequency\'s for the same part of the day: give both and say they disagree, with no cause.',
  networkNotPublished: "Atlas's History has this agency, but its whole-network view isn't published yet. Use route_history for each route asked about.",
  noNetworkDayFigures: (dayType: string) => `Atlas's History has no ${dayType} figures by part of the day for this agency${dayType === 'Weekday' ? '' : '; it has Weekday ones'}.`,
  networkHistory: "Only the years listed: Atlas's History has no schedule for this agency in other years. routesRunning counts the routes with service in this part of the day that year. A route carried from an older schedule hadn't changed since. The newest year counts only the routes History holds a schedule for in that year, so it can list fewer routes than run today (#2235): give its routesRunning as History's count, never as the agency's route total. Route numbers can change between years, so a route that leaves one year and one that joins may be the same service. For today's schedule use routes_at_frequency; its figure can differ.",

  // routes_by_hours
  afterMidnight: 'A last trip after midnight counts as that night, not as early.',

  // schedule_changes
  noComparison: 'Atlas has not built a schedule comparison for this agency.',
  staleComparison: 'This comparison is between schedules as of those dates. The agency may have changed its schedule since, so before saying a route was removed or cut, check route_frequency for today\'s schedule.',
  changesHowToRead: "before and after are Atlas's frequency grades: the route's slower direction and quietest part, as the map colours it. waitMinutes gives the typical waits behind them: a small change in wait can cross into the next grade. tripsPerDay is the route's trips that day. A big grade change with about the same trips usually means one long gap or a branch end, not a cut: check route_frequency's 'shown' before calling it one.",

  // liveNowTools.ts
  liveNotCovered: (a: { name: string }) => `Atlas Live doesn't cover ${a.name}, so it has no live arrivals there. It has the published schedule (stop_frequency).`,
  liveUnreadable: (a: { name: string }) => `Atlas couldn't read ${a.name}'s live arrivals just now, so it has no figure for right now. Offer the published schedule (stop_frequency).`,
  noArrivals: (wanted: { name: string } | null | undefined) => `The agency's live predictions show no ${wanted ? `route ${wanted.name} ` : ''}arrivals at this stop in the next hour.`,
  stopNowReading: 'Give the time of the reading with the figures. For bunching and gaps along the whole route now, use route_now.',
  vehiclesNotRecorded: (a: { name: string }) => `Atlas does not record Live data for ${a.name}, so it has no count of vehicles out now. It has the published schedule (buses_needed gives the vehicles the schedule needs, where Studio has built it).`,
  vehiclesPaused: (a: { name: string }) => `Atlas's recording of ${a.name}'s vehicles is paused, so it has no count of vehicles out now. Offer a recorded week only if route_reliability has one, or the published schedule (buses_needed).`,
  noNetworkCount: (a: { name: string }) => `Atlas records ${a.name}'s vehicles, but it has no network-wide count of vehicles out now for it. For one route right now use route_now; for past weeks, route_reliability and route_bunching.`,
  vehiclesUnreadable: (a: { name: string }) => `Atlas records ${a.name}'s vehicles but this server can't read the current recordings yet, so it has no count for right now.`,
  noVehicleCount: (a: { name: string }, asOf: string | null | undefined) => `Atlas has no current count of ${a.name}'s vehicles${asOf ? ` (the latest is from ${asOf}, too old to call current)` : ''}, so it has no figure for right now.`,
  vehiclesNowReading: 'Give the time of the reading with the figure. For how one route is running now (gaps, bunching), use route_now; for the vehicles the schedule needs, buses_needed.',
  routesNotRecorded: (a: { name: string }) => `Atlas does not record Live data for ${a.name}, so it has no figures for how its routes are running. It has the published schedule (route_frequency).`,
  routesPaused: (a: { name: string }) => `Atlas's recording of ${a.name}'s vehicles is paused, so it has no current readings and no figures for right now. Offer the published schedule (route_frequency), or a recorded week only if route_reliability has one.`,
  routesServerUnreadable: (a: { name: string }) => `Atlas records ${a.name}'s vehicles but this server can't read the current recordings yet. Offer the latest recorded week (route_reliability, route_bunching).`,
  routesUnreadable: (a: { name: string }) => `Atlas records ${a.name}'s vehicles but can't read its current recordings yet, so it has no figures for right now. Offer the latest recorded week (route_reliability, route_bunching).`,
  noStopList: (s: { name: string }) => `Atlas has no stop list for route ${s.name} here, so it can't place vehicles on it.`,
  routeNotRecorded: `Atlas has no current reading for this route: Atlas Live doesn't record it, so it has no figures for right now. Offer the published schedule (route_frequency).`,
  noRouteReading: (asOf: string | null | undefined) => `Atlas has no current reading for this route${asOf ? ` (the latest is from ${asOf}, more than ${LIVE_STALE_SEC / 60} minutes ago)` : ' in the last half hour'}, so it has no figures for right now. Offer the latest recorded week (route_reliability, route_bunching).`,
  routeNowReading: 'Give the time of the reading with every figure. These figures cover the last half hour only; for how the route usually runs, use route_reliability or route_bunching.',

  // liveTools.ts
  liveRoutesOnly: (a: { name: string }, route: unknown) => `Atlas has Live figures for ${a.name} only on these routes; "${route}" is not one of them.`,
  noLiveRoute: (id: unknown) => `Atlas has no Live figures for route ${id} yet.`,
  noLiveRanking: 'Atlas has no ranking of recorded routes for this agency.',
  // #2319 (CIV-4542): an assistant called 512 the only route that got worse, from rows it read by hand at two cut-offs.
  lateMoreThanLastWeek: 'Every route here that was late more often this week than last week, at the standard cut-offs. Name each of them before saying a route was the only one; figures for one route at another cut-off can differ.',
  // #2320 (CIV-4540): an assistant said every late Kingston 2 stop was on Division Street and about a minute late, from one part of the day's list and the direction's name.
  lateStopsEveryPart: "lateStopsEveryPart joins each part of the day's late stops, most delayed first. direction is where the trips are headed, not the street the stop is on. Check any claim about every late stop (where they are, how late) against this list.",
  bunchingStart: 'startShare is the share of bunched or gapped gaps where the route starts; formsAt is the stretch where it forms (pattern "forms") or rises most; risePoints is how many percentage points it rises across that stretch.',

  // atlasData/stopsNear.ts
  within: `Counted from each matched stop. metresAway is how far the route's closest stop is from the nearest matched stop; give it when you say a route is nearby.`,
  servedWithoutDepartures: (withoutDepartures: readonly string[]) => `${withoutDepartures.length === 1 ? 'Route' : 'Routes'} ${withoutDepartures.join(', ')} ${withoutDepartures.length === 1 ? 'stops' : 'stop'} here, but no trip leaves from this stop on this day (often because the trips end here), so Atlas gives no figure for ${withoutDepartures.length === 1 ? 'it' : 'them'} at this stop.`,
  otherStops: 'These stops also match the words asked for. Name them, and ask which one is meant if the question could mean another.',
  loopsBackHere: (name: string) => `A row with loopsBackHere has trips headed back to ${name} itself (a loop), so it names no other destination.`,
  eachStop: (at: { length: number }) => `${at.length} stops share this name (often each side of the street or each platform); the figures read them together, as the map's stop card does. To ask about one of them alone, call again with its stop_id.`,

  // coverageTools.ts
  coverageCountries: (COUNTRY_LABEL: Readonly<Record<string, string>>) => `Atlas has coverage figures for ${Object.values(COUNTRY_LABEL).join(' and ')} only.`,
  noCoverage: (q: string) => `Atlas has no coverage figure for ${q}. It has one only for the metros in its coverage table (whichMetros below); say so rather than estimating.`,
  coverageRun: 'Give the date and the rule with the figures: they come from one coverage run, not a live calculation.',

  // docsTools.ts
  docsWords: "Atlas's own words from its Docs page. Quote or follow them when explaining a figure; don't add a cause they don't give.",

  // nightTools.ts
  noNightGrades: "Atlas's published files for this agency don't carry night grades yet. Use routes_at_frequency with period late or overnight instead.",
  noNightRoute: (a: { name: string }, every: number, day: string) => `No ${a.name} route runs ${headwayOrBetter(every)} from ${NIGHT_HOURS_LABEL} on a ${day.toLowerCase()}.`,

  // onDemandTools.ts
  noZoneOutline: 'This service has no zone outline: the map draws it as its pickup stops, counted in pickup.',
  cantPlace: (place: unknown, name: string | undefined) => `Atlas can't place "${place}" for ${name} here (it places a corner or station by the agency's stops), so these are all its zones.`,
  noPlaceZones: 'No stop name matches every part of that place, so these are all the zones. Try a station or a street name as the stops are named.',
  noZoneNear: (name: string | undefined, within: number) => `No on-demand zone of ${name} covers that place or comes within ${within} m. Ask without a place for all its zones.`,

  // speedTools.ts
  speedRoutesOnly: (a: { name: string }, route: unknown) => `Atlas has speed figures for ${a.name} only on these routes; "${route}" is not one of them.`,
  noSpeedRoute: (id: unknown) => `Atlas has no speed figures for route ${id} yet.`,
  noNetworkSpeed: (a: { name: string }) => `Atlas has no network speed figures for ${a.name} yet. Ask about one route (route_speed).`,
  speedWeekdays: 'Weekdays can differ by route; each route\'s own are in route_speed. For one route\'s every stretch, use route_speed.',

  // toolHelpers.ts
  nowNoService: (n: { next: { label: string } }) => `No scheduled service in this part of the day now. The next part of the day is ${n.next.label}; ask about it for the next service.`,

  // tripTools.ts
  tripTime: (TRIP_TIME_ONE_WAY: string) => `Scheduled minutes from leaving the first stop to arriving at the second; an hour needs at least two trips. ${TRIP_TIME_ONE_WAY}`,
  tripDepartures: 'Departures from the first stop on trips that go on to the second.',

  // list_agencies and find_route (#1192): an on-demand-only service, with zones but no fixed routes
  onDemandOnlyFound: 'is an on-demand service Atlas has, with no fixed routes or schedule.',
  onDemandOnly: 'These are on-demand services Atlas has (rides by request in a zone), with no fixed routes or schedule: Atlas has their zones, hours and trip rules through on_demand_zones, and no route figures.',

  // transfer_waits (CIV-4433: new wording, pending Ryan's OK)
  transferReading: (from: string, to: string) => `Scheduled waits at this stop: for each ${from} trip arriving here, the minutes until the next ${to} trip leaves, grouped by the part of the day the ${from} trip arrives in. typicalWait is the middle wait; noLaterDeparture counts arrivals with no ${to} trip later that day. From the published schedule only: no walking time between stops of this name is added, and Atlas doesn't know whether a connection is held. For the other direction, call again with the routes swapped.`,
  transferStopChoices: 'No stop has exactly this name. These are the closest: ask which one is meant, or call again with one of them.',
  transferStopIdNotFound: 'No stop has this ID. Call again with the stop name.',
  transferRouteNotFound: 'Atlas has no route of this name at this agency. Call find_route with the name as asked.',
  transferSameRoute: 'Both names are the same route. Ask for two different routes.',
  transferRouteNotHere: 'The routes in routeNotHere don\'t stop at this stop; routesHere are the ones that do. Atlas gives no wait for a route that doesn\'t stop here.',
  transferNoTimetable: 'Atlas has no trip times for this stop yet; say so rather than estimating.',
  transferNoWaits: 'Atlas gives no wait when one of the routes has no trip here on this day. Say so; don\'t estimate one.',
  transferStopsTogether: (n: number) => `${n} stops share this name (often each side of the street or each platform); arrivals and departures at all of them are read together. Call again with stop_id for one of them alone.`,
} as const;
