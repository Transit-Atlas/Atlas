/**
 * CIV-4524: the Atlas Studio MCP's answer notes (the note, ...Note and howToRead fields its tools return), in one place,
 * as the site's words are in shared/noticeCopy (MCP-only, so it lives beside the tools). Every string is word for word what the tools sent before the move: a
 * wording change is a visible change, decided by Editorial (docs/style/TEXT.md, Who decides wording; CIV-4304). The guard in mcp/answerNotesGuard.test.ts keeps new
 * notes from being typed inline in mcp.
 */
import { headwayAmount, headwayEvery, headwayEveryList, headwayEveryToSecond, headwayOrBetter } from '../shared/headwayText';
import { clockTime } from '../shared/timeText';
import { STUDIO_MINUTE_RANGE, STUDIO_TARGETS } from '../shared/studioVehicles';
import { BASELINE_STOPS, CUTOFF_LIMITS, LIVE_MIN_SAMPLE, LIVE_SHORT_TRIP_MAX_STOPS, LIVE_SHORT_TRIP_MIN_SEC, LIVE_STALE_SEC } from '../shared/rules/live';
import { countOf, joinList } from '../shared/overflowText';
import { CLOSE_PAIR_MAX_MINUTES } from '../shared/combinedService';
import { NIGHT_HOURS_LABEL } from '../shared/nightService';
import { periodWithHours } from '../shared/config';
import { ALONG_ROUTE_METRES, ENDED_SCHEDULE_HIDE_DAYS } from '../shared/rules/limits';
import { MCP_SERVER_TITLE, PAGE_NAMES } from '../shared/pageNames';
import { STUDIO_FLEET_PAGE } from './pageWords';
import { longDate, longMonthDay } from '../shared/dateText';
import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency';
import { scheduledVehiclesNote } from '../shared/studioWording';
import { LIVE_FEW_MEASUREMENTS } from '../shared/noticeCopy/live';
import { ESTIMATED_TIME_HINT } from '../shared/noticeCopy/cards';
import { OVERNIGHT_PART_OF_ROUTE } from '../shared/noticeCopy/mapKeys';
import { DAYS_SUNDAY_FIRST, dayInSentence, dayPlural, type DayType } from '../shared/rules/days';

/** CIV-7155: what Atlas has no figures for now may be added when its files are next worked out, so no sentence says it never has them. */
export const noneYet = (what: string, routes: string) => `Atlas has no ${what} yet for ${routes}`;
/** The same after a list of routes, none of which has any: "neither has service amounts in Atlas yet". */
export const hasYet = (what: string) => `has ${what} in Atlas yet`;

/** CIV-4728 (W4): Live's one name in every note, from the shared page names, never typed. */
const LIVE = PAGE_NAMES.liveProduct;
/**
 * CIV-5955 (accuracy first): an agency Live records but whose figures this link may not read (Spokane on the public link)
 * is "has no public figures", never "doesn't record", which was false; no reason is given. `held` from liveHeldBack.
 */
const liveLead = (a: { name: string }, held: boolean, doesnt = "doesn't record") => (held ? `${LIVE} has no public figures for ${a.name}` : `${LIVE} ${doesnt} ${a.name}`);


/** The shared "N more … not listed here" sentence (moreLeftOut below), kept outside the object so other notes build on it. */
const moreLeftOut = (left: number, what: string, how: string) => `${left} more ${what} not listed here; ${how}.`;
const askHigherLimit = (max: number) => `ask with a higher limit (at most ${max}) for more`;

/**
 * CIV-5967 (with CIV-5966's words): why a part of the day misses a standard when its service only ends or starts partway
 * ("every 15 min until 8:46 PM"): what runs, then that no regular service does (a last trip or two can still leave: MBTA 35 every 53 until 8:51 PM, last trip 9:13 PM). Never "no regular frequency (every 15 min until …)",
 * which contradicts itself. Null for any other words.
 */
function partwayMiss(shown: string, every: number): string | null {
  const m = /^every (?:\d+–)?(\d+) min( from [^,]*?)?( until [^,]*)?$/.exec(shown);
  if (!m || (!m[2] && !m[3])) return null;
  const rest = m[2] && m[3] ? ', with no regular service before or after' : m[3] ? ', then no regular service' : ', with no regular service before that';
  return `${shown}${rest}, ${Number(m[1]) <= every ? `so it does not meet ${headwayEvery(every)} for the whole part of the day` : `not ${headwayOrBetter(every)}`}`;
}

/** "Friday, December 25" from a YYYYMMDD service date. */
const dayOfDate = (ymd: string) => `${DAYS_SUNDAY_FIRST[new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay()]}, ${longMonthDay(ymd)}`;

/** The next part of the day, left out where Atlas can't name whose timetable it runs (CIV-7507). */
const nextPart = (label: string) => (label ? ` The next part of the day is ${label}; ask about it for the next service.` : '');

/** CIV-7471: a direction's card name inside a sentence: ", eastbound", ", to Union"; nothing where it has none. */
const wayInLine = (way: string | null): string => (way ? `, ${/^\w+bound$/.test(way) ? way.toLowerCase() : way}` : '');

/** CIV-7296: what the longest wait beside a combined figure counts (CIV-4372: never before the first trip, nor after the last where no bus follows). */
const LONGEST_WAIT = 'The longest wait is between two trips, the second of which can be the first one after those hours.';

export const MCP_ANSWER_NOTES = {
  // CIV-5508 (#1710): the one place a cut list says what it left out, "N of M shown; <how to get the rest>", as route_speed's
  // `more` line does. Every capped or filtered list builds its note here; mcp/cutNotes-5508.test.ts keeps the wording in one place.
  shownOf: (shown: number, total: number, how: string) => `${shown} of ${total} shown; ${how}`,
  limitClamped: (asked: number, max: number) => `limit ${asked} is more than the most a list gives; ${max} is the most, so at most ${max} are listed.`,
  askHigherLimit,
  // CIV-5153 (#1584): the API connector drops the server instructions, so the end-date rule rides beside the date in every
  // answer (r1808: 35 of 124 answers gave it). A dated end reads as the site's "Runs until" date; an undated one says so.
  giveEndDate: (end: string) => longDate(end)
    ? `Give the schedule's end date with the figures, in the same answer: the schedule runs until ${longDate(end)}.`
    : `Say with the figures that the agency's schedule gives ${end}.`,
  giveEndDateLine: (line: string) => `Give the schedule's end date with the figures, in the same answer: ${line}`,

  // CIV-6870 (#2101): the figures are a holiday or break week's, so an answer that leaves it out reads as the usual service.
  temporarySchedule: 'Say this with the figures, in the same answer: they are the temporary schedule\'s, not the usual service. The schedule\'s end date is the whole file\'s, not the temporary schedule\'s. Atlas doesn\'t know the reason for it.',

  // CIV-7090 (Strategy, 2026-12-28): an agency whose file lists most routes only to a date.
  mostRoutesEnd: 'Say this with the figures, in the same answer. It is what the agency\'s file lists: never say the agency has shut down, and give no reason for it.',
  routeLastDay: (route: string, date: string) => `${route}'s last day in the agency's schedule was ${date}.`,
  routePastLastDay: (route: string, date: string): string => `${MCP_ANSWER_NOTES.routeLastDay(route, date)} Say so first, and give these figures only as the ones it had then.`,
  routePastLastDayHidden: (route: string, date: string, days: number): string => `${MCP_ANSWER_NOTES.routeLastDay(route, date)} That is over ${days} days ago, so Atlas no longer shows its figures: say so, and give no frequency or headway for this route.`,
  routeRunsOn: (date: string) => `These figures are from the last full week before most of the agency's routes ended (${date}). This route still runs, and its times may have changed since.`,
  namedRouteRunsOn: (routes: readonly string[], date: string) => `The figures for ${joinList(routes)} are from the last full week before most of the agency's routes ended (${date}). ${routes.length === 1 ? 'This route still runs, and its' : 'These routes still run, and their'} times may have changed since.`,
  noFiguresForRoute: 'too long ago: give no figures for it',
  routesPastLastDay: 'Each of these is a route and its last day in the agency\'s schedule, which has passed. Say so for any of them you name, and give its figures only as the ones it had then. This comes before any other note here about these routes having trips, and counts and totals here still include them: say so where you give one.',

  // list_agencies
  // CIV-5509 (#1711 E6): a country no agency in Atlas has says so, with the countries Atlas does cover.
  noCountry: (ctry: string, covered: readonly string[]) => `Atlas has no agency in a country named "${ctry}". It has agencies in ${joinList([...covered])}.`,
  noRegion: (reg: string) => `Atlas has no agency in a state or province named "${reg}". Give its full name or its short form, such as "Ontario" or "ON".`,
  filterAgencies: 'Filter by name or city, region or country to list them.',
  noAgencyOfMode: (query: unknown, nearest: string, kind: string | null | undefined) => `No agency matches "${query}". The closest is ${nearest}${kind ? ` (a ${kind} agency in Atlas)` : ''}, and Atlas has none of the mode asked for there.`,
  // #1686 (CIV-5404): the merged trips read more unevenly than one route alone; the combined figure is that route's own.
  /** CIV-6859: a combined wait's usual figure beside its real longest one. */
  usualAndLongest: (usual: number, longest: number) => `usually ${headwayEvery(usual)}, with waits up to ${headwayAmount(longest)}`,
  /** CIV-7296: the usual wait beside a gap named as what may be the night break. */
  usualWait: (usual: number) => `usually ${headwayEvery(usual)}`,
  /** CIV-7296 (Strategy, 2026-12-25): the waits beside that gap where no one wait is usual; the gap is named with them, so they say they leave it out. */
  waitsBesideNight: (trips: string, shortest: number, longest: number) => `${trips}, with waits from ${shortest} to ${headwayAmount(longest)} apart from that gap`,
  /** CIV-7296 (Strategy, 2026-12-27): where a range to the longest wait would be too wide to show (KATS's limit is the range rule's own). */
  waitsFromTo: (trips: string, shortest: number, longest: number) => `${trips}, with waits from ${shortest} to ${headwayAmount(longest)}`,
  /** CIV-7296 (Strategy, 2026-12-27): a stop's part of the day with two trips: "longest wait 5 min" sounded like good service. */
  /** CIV-7015: the longest wait at the stop asked about, beside each destination's figures. */
  stopLongestWait: (minutes: number, between: string) => `${headwayAmount(minutes)}, between ${between}`,
  stopLongestWaits: `Each destination's longest wait is for its own trips at this stop in that part of the day. ${LONGEST_WAIT} Give it when asked how long a wait can be, and never another stop's or the route's. Where no destination is named, give the one for all destinations together if there is one, or else each destination's.`,
  /** CIV-7015 (Strategy, 2026-12-25): once for the whole answer, where a row with a figure has no longest wait. */
  stopNoLongestWait: "Where a row here has a figure and no longest wait, Atlas gives no longest wait for this stop then. Don't use another stop's instead.",
  twoTripsApart: (trips: string, minutes: number) => `${trips}, ${headwayAmount(minutes)} apart`,
  /** "10 trips", or "2 departures" where trips leaving together count as one: KATS's Transit Office said "2 trips" beside a count of 10. */
  tripsOrDepartures: (trips: number, departures: number) => `${departures} ${trips === departures ? 'trips' : 'departures'}`,
  /** CIV-7296 (Strategy, 2026-12-24): only the usual wait is held; the longest is real, and can fall outside that route's hours. Never "the route's own": Brockton 1 and 12, Sunday 7-11 PM, read 41 beside route 12's own 45. */
  combinedHeldToRoute: (route: string) => `The usual wait is held to route ${route}, because the routes read together came out slower than ${route} alone. The longest wait is the real one between two trips here: give both, and never say adding routes can't lengthen a wait.`,
  // #1656 (CIV-5383): "Express" listed only agencies named for it, so "which agencies run Express routes" was under-answered.
  alsoInRouteNames: (query: unknown, count: number, shown: number) => `${count === 1 ? 'One other agency has' : `These ${count} other agencies have`} "${query}" in route names${count > shown ? ` (the first ${shown} shown)` : ''}; give them when the question is about routes or services, not agency names.`,
  // Atlas-Internal#1806: "RFTA BRT" is the agency RFTA and its route BRT.
  agencyWithRouteWords: (agency: string, rest: string, routes: readonly string[]) => `"${agency}" names this agency and "${rest}" matches its route${routes.length > 1 ? 's' : ''} ${routes.join(', ')}: Atlas covers it. Call the route tools with this agency and route for its figures.`,
  agencyInRouteNames: (query: unknown, agencies: readonly string[]) => agencies.length === 1
    ? `No agency is named "${query}". It appears in route names at ${agencies[0]}, so it may be a service run by that agency.`
    : `No agency is named "${query}". It appears in route names at these agencies, so it may be a service run by one of them: ${agencies.join(', ')}.`,
  operatorRuns: (operator: string, members: readonly string[]) => `${operator} runs ${members.join(' and ')}; Atlas lists each as its own agency.`,
  firstAgenciesShown: 'First 40 shown; narrow the filter for the rest.',

  // CIV-5153 ride-alongs (r1808 L5, CC2): what a Live stop's typical figure measures, so it isn't read as something else.
  // CIV-5242 (Ryan, "1"): unseen trips by hour and direction, in the glossary's not_seen words (never cancelled or missed).
  deliveredByHourDirection: 'delivered.byHourDirection splits each week\'s trips by the hour they are scheduled to start (local clock hour, 0-23; a trip after midnight belongs to the service day before) and their direction (direction, as named in directions): seen is trips with a vehicle seen under their trip number, notSeen is trips with no vehicle reported under their number. Not seen is not a count of cancellations: never call those trips cancelled, missed or not run. These counts leave out trips too short to judge (' + LIVE_SHORT_TRIP_MAX_STOPS + ' stops or fewer, or under ' + LIVE_SHORT_TRIP_MIN_SEC / 60 + ' minutes) and trips Atlas couldn\'t judge, so seen and notSeen together are not every scheduled trip, and the late share can count more departures than they do: never call them the scheduled trips.',
  typicalDelayMin: 'typicalDelayMin is the typical (median) delay of every departure counted at the stop, late or not: not the delay of late departures only.',
  // CIV-5311: a route whose trips are all too short for Live's trip measures has no delivered figure; said, never left as a bare null.
  noDelivered: `delivered is null: Atlas has no delivered-trips figure for this route; say so and don't give one. Live leaves out trips of ${LIVE_SHORT_TRIP_MAX_STOPS} stops or fewer, or scheduled under ${LIVE_SHORT_TRIP_MIN_SEC / 60} minutes, as too short to judge, so a route whose trips are all that short has none.`,
  // CIV-5237 (Ryan, "1": "Add a small-sample note where weekday figures are thin").
  weekdays: `weekdays gives the same weeks over Monday to Friday only, so weekday figures aren't blended with weekends. A weekday figure counting fewer than ${LIVE_MIN_SAMPLE} departures, trips or gaps is thin: say it rests on few, with its count.`,
  // CIV-6367: the map's own days, Saturday and Sunday apart; a week holds one of each, so its figure is thin (fewDays).
  saturdays: `saturdays gives the same weeks over ${dayPlural('Saturday')} only, and is never blended with ${dayPlural('Sunday')} or ${dayPlural('Weekday')}. A week holds one ${dayInSentence('Saturday')}, so its figure carries fewDays ("${LIVE_FEW_MEASUREMENTS}"): say it rests on few days, with the dates.`,
  sundays: `sundays gives the same weeks over ${dayPlural('Sunday')} only, and is never blended with ${dayPlural('Saturday')} or ${dayPlural('Weekday')}. A week holds one ${dayInSentence('Sunday')}, so its figure carries fewDays ("${LIVE_FEW_MEASUREMENTS}"): say it rests on few days, with the dates.`,
  // CIV-5237 (Ryan, "1"): the scheduled gap beside the recorded one, where the file carries it.
  typicalGapMin: 'typicalGapMin is the typical (median) recorded gap behind the vehicle ahead, from the recordings. scheduledGapMin is the timetable\'s typical (median) gap at the same stop, over the same days and part of the day; where it is absent, Atlas gives no scheduled gap for that stop.',

  // Atlas-Internal#1605: a part of the day the route's rows count no trip in, though its first trip, from the timetable, leaves in it.
  timetableOnlyTrips: 'some trips, from the timetable, but no regular frequency',
  timetableOnlyFirst: (time: string, shortStops: number | null = null) => `The route's figures count no trip in this part of the day, but its first trip of the morning, from the published timetable, leaves at ${time}${shortStops == null ? '' : ` and runs only part of the route (${shortStops} stops)`}; Atlas has no frequency for it.`,
  timetableOnlyBoarding: (time: string, trips: number, partway = true) => `The route's figures count no trip in this part of the day${partway ? ', because they count trips partway along the route' : ''}, but ${trips > 1 ? `${trips} trips leave in it, the first at ${time}; Atlas has no frequency for them` : `a trip leaves at ${time}; Atlas has no frequency for it`}.`,
  // CIV-7013 (Atlas-Internal#2182): never "no service" while a bus still leaves a stop. "No trip starts" only where the timetable says so.
  stillRunning: 'a trip still leaves some stops, but no regular frequency',
  stillRunningAtStops: (departures: number, noStarts: boolean) => `${noStarts ? `No trip starts in this part of the day, but ${departures === 1 ? 'a trip that set off earlier still leaves' : 'trips that set off earlier still leave'} some stops in it` : "The route's figures count no trip in this part of the day, but some stops still have departures in it"}: ${departures === 1 ? '1 departure' : `${departures} departures`} at the busiest stop. Never say there is no service then; stop_frequency gives the times at a stop.`,

  /** Atlas-Internal#2084. */
  tripsByDirection: (rows: readonly { direction: string; trips: number; first?: string; last?: string }[]) => `Trips leaving their first stop in this part of the day, from the timetable: ${rows.map(r => `${r.direction}, ${r.trips === 0 ? 'none' : r.trips === 1 ? `1, at ${r.first}` : `${r.trips}, from ${r.first} to ${r.last}`}`).join('; ')}. Say which directions run.${rows.some(r => r.trips === 0) ? ' None means no trip starts that way then; one that set off earlier can still leave some stops.' : ''}`,

  // find_route
  findRoute: 'Call the other tools with the agency and route exactly as listed here. When more than one could be meant, ask which.',
  // CIV-5764: a route asked with no agency.
  routeNumberAgencies: (route: string, n: number, byName = false, onBreak = false, near = false) => {
    const named = near ? `that goes by "${route}"` : byName ? `with "${route}" in its name` : `named "${route}"`;
    return n === 0 ? `No agency in Atlas runs a weekday route ${named}.${byName && !onBreak ? ' The timetable may use another name or only a number for it, so ask which agency or city is meant, and never say there\'s no such route.' : ''}` : n === 1 ? `One agency in Atlas runs a weekday route ${named}.` : `${n} agencies in Atlas run a weekday route ${named} (${byName ? 'the closest names first, then the biggest networks' : 'the biggest networks first'}).`;
  },
  /** CIV-7460: beside the lines called Line N, how many other agencies have a route N, never listed. */
  routeNumberOthers: (n: string, count: number) => ` ${count} other ${count === 1 ? 'agency has' : 'agencies have'} a route numbered ${n}, not listed here.`,
  routeNumberAsk: 'Ask the person which agency or city they meant, naming the ones listed (and how many more there are); give no figure for any of them until they say. In the same reply, say what Atlas can\'t do whichever agency they mean: a late cutoff goes to ' + CUTOFF_LIMITS.lateAfterMin.max + ' minutes at most and in steps of ' + CUTOFF_LIMITS.lateAfterMin.step + ', so a longer or finer one can\'t be used (offer the nearest it takes, never round silently); and Atlas can\'t tell which vehicle is the person\'s own. Say only the one the question touches. If the conversation already named a city or agency, call find_route again with it.',
  routeNameIsAgency: (route: string, n: number) => `No weekday route in Atlas is named "${route}", but ${n === 1 ? 'an agency is: call again with it as the agency.' : 'these agencies are: ask which is meant.'}`,
  agencyReadAsPlace: (asked: string, agency: string, place: string) => `Atlas has no agency named "${asked}". This answer is for ${agency}, which serves ${place}: say so.`,
  // CIV-6292: routes out for a break, listed beside the running ones.
  notRunningNow: 'A route with a status isn\'t running now: say so, with the day it\'s back. Atlas has no figures for it until then.',
  // #1889: one agency runs it, so there is nothing to ask.
  /** CIV-7392 (Strategy, 2026-12-25): one agency, several routes with the name (TTC 29 Dufferin and 929 Dufferin Express). */
  routeNameSeveral: 'Only one agency has routes with this name, and it has more than one. Ask which one is meant, or name the agency and answer for each route listed; never answer for one as if it were the only one. If the conversation named a different city or agency, call find_route again with it.',
  routeNumberOne: 'Only this agency runs a route of this name, so answer for it without asking which is meant: call the other tools with the agency and route exactly as listed here, and name the agency in the answer. If the conversation named a different city or agency, call find_route again with it.',
  // CIV-7460: "GO bus" is one agency's route GO, and more likely GO Transit; "SkyTrain" is only Phoenix's by name.
  routeNameUnsure: 'Only this agency has a route with a name like this, and it isn\'t quite what was asked: another city\'s service, or an agency\'s own name, may be meant. Name the route and agency listed, and ask which agency or city is meant before giving any figure. If the conversation already named one, call find_route again with it.',
  // CIV-4987 (#1542): a route's name given as the agency ("E Line") matches no agency's name at all.
  findRouteNoAgency: 'No agency has a name like this. If it is a route\'s name, call find_route again with the agency that runs it (its city works too) as agency and this name as route; if the agency isn\'t known, ask which city or agency is meant.',

  // route_frequency
  // Round 4 M7: an assistant added the Expo Line's five branch rows (454) and set them against trip_time's 427 Waterfront to
  // Metrotown trips; trips ending short of a branch's end count in that row too (CIV-2233).
  branches: 'Branches that end at the same stop and run the same each hour are one row, with their trips counted once; a "via" pattern that runs differently is its own row, as in hourly. from is the stop where most of its trips start; startsAt, where given, names each stop they start at. startsNote, where given, says how many of its trips leave the stop in from and where the others start: give it with the trips, and never say all of them leave from there. The trips in a row also count trips that end short of its end stop, so one trip can count in several rows: the rows do not add up to the route\'s trips. For how many trips run between two stops, use trip_time.',
  cardLines: "A part of the day's cardLines are the route card's own lines, one per direction or branch: the shared stretch, each branch and each short turn, with the card's own words. A line's longestWaitMinutes is the longest scheduled wait between two of its trips in that part of the day (not the wait before its first trip or after its last): give it beside the line's typical wait when asked how long a wait can be, and say it is the longest, not how often it runs. Where the line says that wait is at its last stop, say so with it: it was read there, and can differ at the stop the line's figure is read at. A longer gap named in the line itself (\"with one 30 min gap\") starts in that part of the day and ends after it, so longestWaitMinutes, which counts only waits inside the part of the day, can be shorter: give both, and say so. Asked how long a wait can be on a branch or short turn whose line has no longestWaitMinutes, say \"Atlas has no longest wait for this line in this part of the day.\" The shared stretch's line carries one only where it reads Irregular, and a night line never does: don't say it of them. On a line that reads Irregular it can be the only wait (two trips) or one long break. They are not the map's grade: map's waitMinutes and shown are the whole route's grade (its slower direction's typical wait, counting the wait from the start of the part of the day to the first trip), so a branch line can be steadier than the grade (a route graded Irregular whose branches each run every 26 or 34). A figure in hourly is one hour's gap at that column's stop, so the two can differ for one route (TransLink 321 late night: an hour of 36 min beside a period of every 20–35): name which measure each figure is, never give two figures for one question without saying so. Where readAtLine is given, readAt is that line's stop only, and the other lines' times can be at other stops: don't name one for them. A direction's readAt names the stop its lines are read at: a time in a line (\"every 35 min from 4:19 PM\") is that stop's, so it can be later than the first trip's start from its first stop (directionSpans gives that).",
  shorterTripsFirst: "Where a direction has shorterTripsFirst, its first is the first bus that runs the whole route. shorterTripsFirst lists the earlier buses, which run only part of the route: when each one leaves and how many stops it makes. Name them along with the first bus, and never say that no bus runs before it.",
  firstIsShort: (stops: number, full: string) => `This first bus runs only part of the route (${stops} stops). The next bus that runs the whole route leaves at ${full}. Say both.`,
  /** CIV-7740 (Strategy, 2026-12-27): the same for a last bus. */
  lastIsShort: (stops: number, full: string) => `This last bus runs only part of the route (${stops} stops). The last bus that runs the whole route leaves at ${full}. Say both.`,
  /** CIV-7070 (Strategy, 2026-12-25): a bus from another stop, beside first and last at the direction's main first stop. */
  earlierElsewhere: (stop: string, time: string) => `An earlier trip leaves ${stop} at ${time}.`,
  firstStartsEarlier: (first: string, stop: string, time: string) => `The ${first} trip starts earlier on the line, at ${stop}, at ${time}.`,
  laterElsewhere: (stop: string, time: string) => `A later trip leaves ${stop} at ${time}.`,
  /** CIV-7070 (Strategy, 2026-12-27): how many of a branch's trips leave the stop it is said to run from, and where the others start. `most`: how many of the others start at `at`. */
  branchStarts: (b: { stop: string; leave: number; others: number; most: number; at: string | null; tied?: boolean }) => `${b.leave} of them ${b.leave === 1 ? 'leaves' : 'leave'} ${b.stop}; ${b.at == null ? (b.others === 1 ? 'the other starts elsewhere' : 'the others start elsewhere')
    : b.others === 1 ? `the other starts at ${b.at}` : b.most === b.others ? `the others start at ${b.at}` : b.most * 2 > b.others ? `most of the others start at ${b.at}` : `the others start at several stops${b.tied ? '' : `, most often ${b.at}`}`}.`,
  /** CIV-7740: only in an answer where a direction's last is later than the line's (REM A1: 1:44 AM at Gare Centrale, on a train that left Bois-Franc at 1:26). */
  directionLastLater: (directions: readonly string[]) => ` One exception here: ${directions.length ? directions.join(' and ') : 'one direction'} has a last later than service.last. That trip didn't start at the stop its last is timed at: it set off from an earlier stop, no later than service.last, and leaves this one at that time. Give that last with its stop, never as when the trip starts. service.last is when the day's last trip sets off, so the two don't conflict.`,
  shorterTripsFirstRow: 'Where a route has shorterTripsFirst, its first is the first bus that runs the whole route. shorterTripsFirst lists the earlier buses, which run only part of the route: when each one leaves and how many stops it makes. Name them along with the first bus, and never say that no bus runs before it.',
  directionSpans: "directionSpans gives each direction's first and last trip of the day, as the route card's directions read: first and last are when trips of that direction leave their first stop (from; where its trips start at different stops, from is null and origins names each, so never name one of them as where the first trip leaves; originTimes, where given, has each stop's own first and last). firstStartsEarlier says where and when the first trip itself set off, where it started further back than from. earlierElsewhere and laterElsewhere are a trip from another stop, before the first or after the last from that one: give it with its stop. Times after midnight read as the service day, and a first said as \"during the 5 AM hour\" is all Atlas has for that direction's start. An exact first, here and in the whole line's service.first, comes from the timetable, so a trip before 5 AM shows with its own time; where a direction's first is still said by the hour, the timetable could not tell which direction the line's first trip runs, and service.first is the line's own. lastAtLineStop is the same last trip's departure at the stop the part-of-the-day figures are read at: a card's \"every 30 min until 12:23 AM\" is that, later than the last trip's start from its first stop (11:47 PM), so the two are one trip, not a conflict. A direction's breaks are the waits between two trips, with a whole clock hour or more in which no trip leaves that way, that are much longer than its usual wait at that time of day (or any such wait where too few trips run to have a usual one): say how long each is. service.breaks is the whole line's: the times when no trip starts in any direction, each from the last start before it to the next one. A bus already on its way can still be running then, so say no trip starts, never that there is no service. Give each direction's first and last with its name; for the last trip from one stop, use stop_frequency.",
  // route_frequency stops (CIV-4788)
  stopsInOrder: "Each direction's stops in order from the published schedule, along its main pattern (the one most trips run), first to the last listed stop, with the count of listed stops. Where a pattern has continuesTo, its list stops short there: the route continues to that stop, and the stops between the last listed stop and continuesTo are not listed. otherPatterns are the branches, short turns and patterns that skip stops: each lists its own stops, the ones the main pattern lacks (notOnMainPattern) and the main pattern's stops it doesn't serve (mainStopsNotServed). A stop is served by a pattern only when it is in that pattern's own list. Atlas gives no trip times here.",
  branchShared: "A part of the day's branchShared names each stretch several branches run together, from its first stop to its last, with no stop asked for: combined is the route card's own Shared stretch line for it, and eachBranch is each branch's own frequency, the same card lines. Give the combined figure for the shared stretch and each branch's figure for its own, naming both; the two differ by design, so never give one for the other. Where the card shows no Shared stretch line, combinedAtStop is every trip of the route at the stop named in at, counted the way combined_frequency counts them (trips in the same minute count as one): say it is read at that stop. A combined figure holds only between the named stops, and for departures from those stops. waitMinutes and shown are still the whole route's grade. A stretch names its first and last stops only: whether a stop lies on it, and whether every trip stops there, is not in this answer (CIV-4902, round 5 M7); for one stop's own trips, call stop_frequency, and don't say every train or bus stops at it. Every Shared stretch line in schedule or cardLines has its stretch here (CIV-6665); where Atlas's data names no first or last stop, readAt is the stop its figure is read at and stops how many stops it covers: say so, and don't name its ends or say a stop is on it. Where someBranchesRunOppositeWays is true, the branches don't share a stretch: say the figure is read at the readAt stop and that some of the branches named run the other way, and never call it a frequency every branch gives (CIV-6830).",
  // CIV-6873: only in an answer with such a line.
  branchSharedOneStop: "Where a branchShared entry has oneStopOnly, the branches meet only at the readAt stop and share no stretch: combined is the card's figure read at that one stop, where it can count buses that end there, and combinedAtStop is how often the route's buses leave it, all branches together (absent where none leaves). Asked how often someone can catch a bus there, answer with combinedAtStop, never combined, which can be more frequent than the buses that leave. Say it is one stop and never call it a shared stretch, even where the card's line does.",
  // CIV-5481 (#1698): a name shared by several routes gets no figures until one is picked.
  routeNameTie: (asked: unknown) => `"${asked}" is the name of each route in matches. Atlas gives no figure until one is picked: ask which is meant (name each with its mode, where it goes and its hours that day), or call again with its route number, or its askWith where it has one. askWith is only for calling again: never read it out as the route's name.`,
  /** CIV-5279: a name several routes' names begin with, and none is exactly ("Green Line" at the MBTA). */
  routeNameBegins: (asked: unknown) => `The name of each route in matches begins with "${asked}". Atlas gives no figure until one is picked: ask which is meant (name each with its mode, where it goes and its hours that day), or call again with its route number, or with the name to ask with where one is given. That name is only for calling again: never read it out as the route's name.`,
  /** CIV-5279: a line's everyday name that isn't in the agency's schedule (shared/routeNicknames.ts). */
  routeNickname: (asked: string, agency: string, route: string) => `"${asked}" is route ${route} at ${agency}; its schedule doesn't use that name.`,
  /** CIV-7103: a shared name where only one of its routes runs on the day asked. */
  sharedNameNotToday: (others: readonly string[], day: string) => `${joinList(others)} ${others.length === 1 ? 'has' : 'have'} the same name, but Atlas has no ${dayInSentence(day as DayType)} figures for ${others.length === 1 ? 'it' : 'them'}: say so in a few words, never that ${others.length === 1 ? "it doesn't" : "they don't"} run.`,
  /** CIV-7103: a shared name where Atlas has the tool's figures for only one of its routes. */
  busesSameNameInFile: (name: string, figures: string) => `Two of this agency's routes are called ${name}, and the ${figures} go by name, so Atlas has no figure for either one alone. Say so, and don't estimate a number yourself.`,
  /** CIV-7155: the Fleet page's file has nothing for the route at any time, so its hours are no reason. A new route can be missing only until the file is next worked out. */
  busesRouteNotThen: (route: string, figures: string, period: string, day: DayType) => `Atlas has no ${figures} for route ${route} in the ${period} on a ${dayInSentence(day)} (never say it doesn't run then). It has them for another day or part of the day: say so, and don't estimate a number yourself.`,
  busesRouteNotInFile: (route: string, figures: string) => `${noneYet(figures, `route ${route}`)}; they are worked out ahead of time, and this route isn't among them. Say so, and don't estimate a number yourself.`,
  changesSameNameLeftOut: (names: readonly string[]) => `${joinList(names)} ${names.length === 1 ? 'has' : 'have'} the same name, and this comparison doesn't say whether ${names.length === 1 ? 'it' : 'they'} changed: say so.`,
  changesSameNameTogether: (name: string) => `Two or more routes are called ${name}, and this comparison lists them as one: say its result can't be put on either one alone.`,
  sharedNameNoneFit: (typed: string, routes: readonly string[], lack: string) => `Open the answer with this: ${joinList(routes)} ${routes.length === 2 ? 'both' : 'all'} go by "${typed}", and ${routes.length === 2 ? 'neither' : 'none of them'} ${lack}. Say so for each. A route named below that isn't one of these isn't the one asked for: never give its figures as theirs.`,
  sharedNameOffToday: (typed: string, here: readonly string[], elsewhere: readonly string[], day: string) => `Open the answer with this: ${joinList(here)} ${here.length === 1 ? 'goes' : 'go'} by "${typed}" and ${here.length === 1 ? 'stops' : 'stop'} here, but Atlas has no ${dayInSentence(day as DayType)} figures for ${here.length === 1 ? 'it' : 'them'}: never say ${here.length === 1 ? "it doesn't" : "they don't"} run that day. ${joinList(elsewhere)} ${elsewhere.length === 1 ? 'has' : 'have'} the same name and ${dayInSentence(day as DayType)} figures in Atlas, but from other stops than the one asked about.`,
  sharedNameNoFigures: (typed: string, others: readonly string[], what: string, only: string) => `Open the answer with this, before any figure: ${noneYet(what, joinList(others))}, which ${others.length === 1 ? 'shares' : 'share'} the name "${typed}". Every figure here is for ${only} only: name it with each figure, and never give one as the answer for "${typed}" or for ${joinList(others)}.`,
  // Atlas-Internal#1783 (CIV-5353 b3): a mistyped name loosely matched a route and the answer never said no route matches it.
  routeAskedNoExactMatch: (asked: unknown, found: string) => `No route is named "${asked}"; these figures are for ${found}, the closest match. Say both when you give them.`,
  // #1517 (round 5 AG11): asked about Guelph's 99, an answer never said 99Lite is a separate route.
  // #1518 (round 5 AG3): asked about route 7 "in Ottawa", an answer never said STO (Gatineau) also serves the area.
  otherAgenciesAlong: (agency: string) => `Other agencies Atlas lists apart from ${agency}, with a stop within ${ALONG_ROUTE_METRES} m of one of this route's stops. Always name them in the answer, even when the question names ${agency}: say you gave ${agency}'s route and they also serve the area.`,
  variantRoutes: (route: string) => `Separate routes whose number starts with ${route}, with their own figures. Say they are separate, name them, and offer them.`,
  sameName: (agency: string) => `Other ${agency} routes with the same name, often a night or express version on the same street. They serve this street too; combined_frequency between two stops counts them together.`,

  // routes_at_frequency
  shownSlower: (minutes: number, onMap: number) => `Not counted as ${headwayOrBetter(minutes)}: the map's every-${minutes} filter keeps these routes, but their schedule reads "Irregular" or nothing that often. If you name them, give their schedule. rank_agencies and compare_agencies count them, as the map does, so they give this agency ${onMap} (routesMeetingOnMap).`,
  // #1891: rank_agencies gave TransLink 3 routes at 5 minutes where routes_at_frequency listed 1, and neither said why.
  countedAsMap: 'routesMeeting counts the routes Atlas\'s map keeps at this frequency. routes_at_frequency can list fewer as meeting: it puts a route whose schedule reads slower under shownSlowerThanAsked. If the two differ, say so and that this is why.',
  noneMeeting: (minutes: number) => `No route meets ${headwayOrBetter(minutes)} in this part of the day. Say so, then give the most frequent route running (mostFrequentRunning) and how many routes run with a regular frequency (routesRunningInPeriod of routesOnDay), plus any with only some trips (routesWithSomeTripsOnly).`,
  someTripsOnly: 'routesRunningInPeriod counts only routes with a regular frequency in this part of the day. routesWithSomeTripsOnly more run some trips here but no regular frequency, each named in someTripsOnly with its schedule: give them all, and never say these routes have no service. One whose schedule there gives an "every" figure runs that often for only part of these hours: say so, not that it has no regular frequency.',
  leftOutByRule: (minutes: number) => `These routes' typical wait is ${headwayOrBetter(minutes)}, but some of their waits in this part of the day run longer, so the map's every-${minutes} filter leaves them out. Name them when you answer.`,

  partOfPeriod: (minutes: number) => `These routes run ${headwayOrBetter(minutes)} while they run, but their service starts or ends partway through this part of the day, so they don't count as ${headwayOrBetter(minutes)} for all of it. Name them with their times.`,

  // Atlas-Internal#2088
  runningLessOften: (minutes: number, routes: readonly string[]) => `${routes.length === 1 ? 'One other route' : `${routes.length} other routes`} with service in this period ${routes.length === 1 ? 'runs' : 'run'} less often than ${headwayEvery(minutes)}${routes.length <= 12 ? `: ${joinList([...routes])}` : ''}. route_frequency gives how often.`,

  // compare_agencies
  // #1409 (CIV-4538): an assistant said 2 of Brampton's 3 weekday routes stay on Sunday from the two counts; only 502 does.
  vs: 'Each agency\'s vs block is the same count on the vs day and part of the day; change is its routesMeeting minus the first. routesKept meet the bar on both, routesDropped only on the first, routesAdded only on the vs day and part of the day: say which routes stay from these lists, never from the counts.',
  sameAgency: (names: readonly string[], agency: string) => `${names.map(n => `"${n}"`).join(' and ')} are the same agency (${agency}), shown once.`,

  // service_amounts (CIV-4446, CIV-4728 W3: Editorial's line, in plain words)
  // #1658 (CIV-5385): a route that runs all night has no first or last trip (#1867).
  spanWithoutAllNight: 'The routes in allNightRoutes run all night, so the network has service through the night: they have no first or last trip of the day, and agencyTotal.span is the first and last trip of the other routes (null when every route runs all night). Say so beside the span.',
  serviceAmountsNotBuilt: (agency: string) => `Atlas has not built service amounts for ${agency} yet: they come with its next schedule rebuild.`,
  inService: 'Trip-hours count each trip\'s scheduled time from its first stop to its last. An agency\'s own published hours also count time between trips, such as waiting at the end of the line, so they run higher; Atlas has no figure for that time.',
  total: 'The agency total is the sum of the routes listed here; its span runs from the earliest first trip to the latest last trip.',
  notCounted: 'These routes are on the map that day but have no trips in Atlas\'s schedule, so they are not in the total.',
  km: 'tripsWithoutKm are trips with no shape to measure; their km is not in the figure.',
  // #1568 (CIV-5095): the agency's published timetable predates km, so no km is given at all.
  kmNotBuilt: (agency: string) => `Atlas has no km figure for ${agency} yet: its published timetable was built before Atlas measured km. Give trips and trip-hours only; never work out a km figure.`,

  // buses_needed
  olderSchedule: (feed: string) => `These figures come from an older schedule file (${feed}) than the newest one on this Mac.`,
  // CIV-5234 (Ryan, 2026-12-12: a planner can set any frequency): any whole minute in the range is worked out, for the three day types.
  targets: (vehicles: string) => `${MCP_SERVER_TITLE} works ${vehicles} out for any frequency from ${STUDIO_MINUTE_RANGE.min} to ${STUDIO_MINUTE_RANGE.max} minutes, to the second (7.5 or 7:30) (without 'every', the preset ${headwayEveryList(STUDIO_TARGETS, 'comma')} minutes), for weekdays, Saturdays and Sundays. For a frequency or day outside that, say Atlas has no figure; don't work one out yourself. If the person asks for an estimate anyway, or you give a bound such as "more than" one of these figures, say in the same sentence that it is yours, not Atlas's.`,
  // Atlas-Internal#1787 (CIV-5927): TTC 32 at every 5 had no figure while the note said any frequency works.
  targetsPresetsOnly: (vehicles: string) => `For this agency, ${MCP_SERVER_TITLE} has ${vehicles} figures only at the preset ${headwayEveryList(STUDIO_TARGETS, 'comma')} minutes for now, for weekdays, Saturdays and Sundays. For any other frequency, say Atlas has no figure yet; don't work one out yourself. If the person asks for an estimate anyway, or you give a bound such as "more than" one of these figures, say in the same sentence that it is yours, not Atlas's.`,
  busesDay: (day: string, referenceDate: string) => day === 'Weekday' ? `A representative weekday in the week of ${referenceDate}.` : `A ${day} in the week of ${referenceDate}.`,
  busesEveryOutOfRange: (every: unknown) => `${MCP_SERVER_TITLE} works vehicles out for frequencies from ${STUDIO_MINUTE_RANGE.min} to ${STUDIO_MINUTE_RANGE.max} minutes, written as minutes (7.5) or minutes and seconds (7:30); ${String(every)} isn't one. Say so, and don't work out a figure yourself.`,
  busesMapTier: (every: number, tier: number | null) => tier == null || tier === every ? '' : `The figure is for ${headwayEveryToSecond(every)}. If that frequency were drawn on Atlas's frequency map it would be coloured as ${headwayEvery(tier)}, the map's tier for it; the map has no ${headwayEveryToSecond(every)} colour.`,
  // Atlas-Internal#1722 (CIV-5537): plain words a planner can use, naming the routes; never how Atlas's files are built.
  busesNoEveryFigure: (every: number, routes: readonly string[]) => `${MCP_SERVER_TITLE} doesn't have a figure yet for the vehicles needed for ${headwayEveryToSecond(every)} on ${joinList([...routes])}. Say so, give today's counts for ${routes.length === 1 ? 'it' : 'them'} (scheduled now, and needed at the current frequency), and don't work one out or estimate it yourself.`,
  busesNoDayFigure: (day: string, figuresName: string) => `${MCP_SERVER_TITLE} doesn't have ${day} ${figuresName} for this agency yet. Say so, don't use the weekday figures for ${day}, and don't estimate a number yourself.`,
  // #1586 (CIV-4236 S3): the typical wait sat unlabelled beside the grade ("every 20 min" → "every 60 min", waitMinutes "20 → 31"),
  // and an answer gave "every 20 to every 30". The words travel with the figures.
  changeTypicalWait: (before: number | string, after: number | string) => `typical wait ${before} → ${after} min`,
  // #1586 (CIV-4236 H2): History's newest schedule, read the older way, is named so on its own row where today's map row
  // follows it (504 midday: Nov 2026 "every 5–10", today "every 10"), so the two figures aren't swapped.
  historyOlderRow: (label: string) => `${label} (read the older way)`,
  // CIV-4418 round 1 (B6): an assistant added Kingston's routes one by one and called the sum Atlas's.
  busesTargetOnSharedStretch: "These routes share a stretch, so each neededAt target is how often trips come on that shared stretch, all branches together: each branch runs less often (every 10 on the shared stretch is about every 20 on each of two branches). The route's own wait (route_frequency's waitMinutes) is each branch's, so neededAt at that figure is not the current service; neededAtCurrentFrequency is.",
  // CIV-2016: the counts are Atlas's, from the schedule, without spares; the same line Fleet shows under its figures.
  busesHowToRead: (vehicles: string) => `${scheduledVehiclesNote(vehicles)} Every count here is of ${vehicles}; the field names say "Buses" for every mode. 'scheduledNow' is ${vehicles} on these routes at the middle of the period; 'neededAtCurrentFrequency' is ${vehicles} needed at each pattern's own frequency (running time plus layover, divided by the minutes between ${vehicles}, rounded up once for the group). Give both for the route's own group beside any figure at a frequency asked for, not only the agency's totals. Where branches share a middle section, a target is for that middle, and its trips go to the branches in their current shares ('WithBranchesEven' splits them evenly). Trips to and from the garage are not in schedules and not counted. 'runningMinutesAllPatterns' and 'layoverMinutesAllPatterns' add up every direction and branch of the group (short turns left out), so they are not one round trip: never divide them by a frequency to check or replace a count. Atlas gives no total across groups: asked to add them up, count each group once (routes listed together in routesSharingBuses share the same ${vehicles}, so never add them route by route) and say the total is your sum, not an Atlas figure.`,

  // CIV-4790 (Ryan's pick, 2026-12-09): totals, shares and ranks come from the server, each share naming its base.
  /** Atlas-Internal#2062: a figure for one route's group never said whether other routes share its vehicles. */
  busesGroupFormedBy: (routes: readonly string[], vehicles: string) => routes.length === 1
    ? `The ${routes[0]} forms this group alone: no other route shares its ${vehicles}. Say so with the figure.`
    : `${joinList([...routes])} share ${vehicles}, so these counts are for all of them together. Say so with the figure.`,
  busesTotalFormedBy: (vehicles: string, groups: number, routes: number) => `The agency total is ${STUDIO_FLEET_PAGE}'s own figure: the ${groups} groups of routes that share ${vehicles} (${routes} routes) added up, each group counted once, so none is counted twice. Give this total as Atlas's; never add the groups yourself. A target for which any group has no figure has no total.`,
  // CIV-5386 (#1659, stress3 W41): "how many of the TTC's AM-peak vehicles are streetcars" was answered by adding routes.
  busesByMode: `byMode splits this same total by mode: each group of routes sharing vehicles is in one row, so the rows add up to the total. For one mode's count, give its row as Atlas's; never add routes up yourself.`,
  busesTotalMissing: (every: number) => `Studio has no figure for the whole agency at ${headwayEvery(every)}: at least one group of routes has none. Say so; don't add the others up.`,
  shareBase: (n: number, base: number, day: string, periodWithHours: string) => base === 0
    // Transit-Atlas/Atlas-Internal#1564: Ontario Northland's coaches run at midday, a few trips each, but none has a frequency figure then.
    ? `None of its routes has a frequency figure on ${day === 'Weekday' ? 'weekdays' : `${day}s`} in the ${periodWithHours}, so there is no share. That is not the same as no service: a route with only a few trips then has no figure. Never say no routes run then.`
    : `${n} of the ${base} routes running on ${day === 'Weekday' ? 'weekdays' : `${day}s`} in the ${periodWithHours}`,
  // CIV-5063: a limit over the cap was cut to it with the note last, after the rows, so answers missed it; it now comes before the ranking and names the number asked.
  // Atlas-Internal#1897
  rankPeers: "Similar means half to double the agency's own weekday routes, leaving out occasional ones (school runs, a few trips a day), and the same kind of agency. Every route counts at an agency that runs only occasional ones, and at four whose service is mainly commuter, intercity or campus (Bustang, Duke, TriCounty Link and Xpress GA). Say so with the ranking.",
  // Atlas-Internal#1776 (CIV-6602): a ranking of more agencies than its rows gives the rest as places and counts, ties whole.
  rankPlacesPast: (asked: number, rows: number, past: number, compared: number, lastRank: number | null) => `You asked for ${asked} agencies: the first ${rows} are in ranking with their routes, the next ${past} in rankingContinued with their place and counts, ${rows + past} of the ${compared} compared. Give all ${rows + past}, in one list. ${lastRank != null ? `The last place given is ${lastRank}, and every agency tied at it is listed. ` : ''}tiedWith says how many others share a place, and scheduleValidThrough is the date each agency's schedule runs to. For the later ones' routes, call routes_at_frequency.`,
  // CIV-5869: the limit stops in the middle of a tie, so the last row shown reads as alone at its rank unless the rest are named.
  rankTiedAtCutoff: (rank: number, beyond: number, shown: number) => `The ranking stops at ${shown} agencies, in the middle of the tie at rank ${rank}: ${beyond} more ${beyond === 1 ? 'agency shares' : 'agencies share'} that rank, named in tiedAtCutoffAgencies past the rows shown. Name them when you name the last row shown; don't present that row as alone at its rank.`,
  /** CIV-6746: a long tie of agencies with no route at the bar, counted rather than named. */
  rankTiedAtNone: (rank: number, beyond: number, shown: number, minutes: number) => `The ranking stops at ${shown} agencies, inside the tie at rank ${rank}: ${beyond} more agencies share that rank, and none of them has a route ${headwayOrBetter(minutes)} in this part of the day. Say so with that count; don't present the last row as alone at its rank. To see which they are, ask again for one region.`,
  /** Atlas-Internal#1555: a row names only its first routes meeting the bar; routesMeeting is the whole count. */
  rankRoutesListed: (shown: number, of: number) => `routes names ${shown} of the ${of} routes meeting the bar; routesMeeting counts all ${of}. For this agency's full list, call routes_at_frequency for it with the same day, period and every.`,
  shareHowToRead: 'A share is of the routes running in that part of the day, never of the whole network or the city. Say its base with it ("12 of the 40 routes running on weekdays at midday"), and give the percent as Atlas\'s.',
  rankHowToRead: (set: number) => `A rank counts the ${set} agencies Atlas ranks on this server by routes meeting the bar, ties sharing a place (tiedWith); say what it is of ("3rd of ${set} agencies"). rank_agencies lists them with filters and ranks by share on request.`,
  askedAgencyOutside: (name: string, why: string) => `${name} is not in this ranking: ${why}.`,
  // CIV-4971 (Transit-Atlas/Atlas-Internal#1532): rank_agencies with order fewest.
  rankFewest: 'fewest first: rank 1 has the fewest routes meeting the bar (or the lowest share, with rank_by share), from the same counts as the default order. Agencies tied at the bottom share rank 1: name every tied agency, never pick some of them.',
  rankRowNoFigure: 'A row marked noFigureInPeriod has no route with a frequency figure in that part of the day (a route with only a few trips then has none, such as an intercity coach). Say Atlas gives it no frequency then; never say it has no service or no routes running.',
  rankNoFigureInPeriod: 'None of these agencies\' routes has a frequency figure in that part of the day (a route with only a few trips then has none, such as an intercity coach), so they are not ranked fewest and are not counted in agenciesCompared. Say Atlas gives them no frequency then; never say they have no service, or the fewest frequent routes.',
  totalsEndedCounted: (n: number, days: number) => `${n} ${n === 1 ? 'agency' : 'agencies'} whose schedule ended over ${days} days ago ${n === 1 ? 'is' : 'are'} not counted in the total, and Atlas shows no figures for ${n === 1 ? 'it' : 'them'}.`,
  listTotalsHowToRead: "These totals are the site's own: the Agencies page's agency count and each agency page's route count, a parent agency once and each route once. answeredHere is the part Atlas has figures for on this server; notAnsweredHere is left out by its data terms (the map still shows it) or has no schedules here; schedulesEnded is not counted in the total and has no figures. Give the totals as Atlas's; never add agencies or routes up yourself.",

  // CIV-4501 (CIV-4418 rounds 1-2: B6, F44, P17, M6): an assistant's own sum, ratio or walking time was given as Atlas's.
  ownFigure: (atlasGives: string) => `${atlasGives} Any sum, ratio, share or time you work out from these is yours: say so in the same sentence ("by my count", "my estimate"), never as Atlas's figure.`,
  ownFigureNear: 'Atlas gives distances in metres, not walking times.',
  ownFigureAgencies: "Atlas gives each agency's own count, not totals or ratios across agencies.",
  ownFigureRoutes: "Atlas gives each route's own minutes between trips, not how many times as often one route comes as another.",

  // routes_near
  noPlaceMatch: 'No stop name matches every part of that place. Try a station or a street name as the stops are named.',
  // CIV-5866: routes_near lists every route it found, so the total and the shown count say the list is complete (a
  // list with no total read the same whether it held every route or only some of them).
  routesNearTotals: (shown: number, total: number, metres: number) => total === 0
    ? `No routes within ${metres} m of the matched stops: 0 routes in total, 0 shown.`
    : shown < total
      ? `${shown} of ${total} routes within ${metres} m of the matched stops are shown here; ${total - shown} more are not listed.`
      : `All ${total} routes within ${metres} m of the matched stops are shown here: ${shown} of ${total} routes, so this list is complete. Give the total with the routes.`,

  // stop_frequency
  // CIV-4736: combined_frequency asked with routes and no stops answered 'No stop matching ""'.
  // CIV-4800 (#1508, Ryan picked 1): a route that runs only part of a period reads in the route card's words, as Studio shows it.
  changesPartPeriod: `Where a route runs only part of a part of the day, before and after are the route card's words ("every 60 min until 5:17 PM"), as ${MCP_SERVER_TITLE} shows them; give those. mapGrade is the map's grade for the whole part of the day: give it only as a second line.`,
  giveTwoStops: 'combined_frequency needs the stop the trips leave from (from_stop) and a stop they reach (to_stop). Ask which stretch is meant; for every route leaving one stop, use stop_frequency.',
  giveStop: 'Give a stop name or corner (stop), or one stop\'s ID (stop_id).',
  // CIV-4720: stop "Oakwood & Eglinton" with stop_id 5916 answered for Oakwood & St Clair without a word.
  stopIdNameDiffers: (stopId: string, matched: string, asked: string) => `Stop ID ${stopId} is ${matched}, not "${asked}": these figures are for ${matched}. Say so, or ask which stop was meant.`,
  stopIdNotFound: (agency: string, stopId: string | null) => `${agency} has no stop with ID ${stopId}. Ask by the stop's name instead.`,
  // Atlas-Internal#1849 (CIV-5954): a place no stop is named for, whose closest stop names sit at separate sites.
  severalPlaces: (n: number) => `No stop is named for this place exactly, and the closest stop names are at ${n} separate places, too far apart to be one. Atlas lists no routes for them together: ask which place is meant, naming each by its stops here, or call again with one of these stop names exactly.`,
  severalStops: 'Several stops match. Ask which one is meant, or call again with one of these names exactly.',
  noPlaceMatchClosest: 'No stop name matches every part of that place. The closest stop names are in closest: ask which one is meant, or call again with one of them.',
  noStopMatch: 'No stop name matches every part of that. Try the stop as the agency names it, or a corner.',
  // #1671 (CIV-5360): every not-found answer lists the closest names the same way, so the next call can use one.
  agencyTimeZone: 'Each row\'s time zone and its UTC offset right now come from the time zone database. Give the zone and offset as listed; never name a zone or offset from memory (a region\'s rules change, as British Columbia\'s did).',
  routeIsAskedAgency: (route: string, agency: string, routes: readonly string[], count: number) => `"${route}" is the agency's own name, not one of its routes. ${agency} runs ${count} ${count === 1 ? 'route' : 'routes'}${routes.length ? `: ${routes.join(', ')}` : ''}. Call again with one of them as route${routes.length ? '' : ' (find_route lists them by name)'}.`,
  findRouteNoneMatch: (route: string, agency: string) => `None of ${agency}'s routes matches "${route}". The routes listed are all of its routes: call again with one of them.`,
  findRouteNoneClose: (route: string, agency: string, count: number) => `None of ${agency}'s ${count} routes matches "${route}" or comes close: ask for a route by its number or name.`,
  routeIsAgency: (route: string, asked: string, other: string) => `"${route}" isn't a route of ${asked}: it is its own agency in Atlas, ${other}. Call again with agency "${other}".`,
  routeOnOtherDays: (route: string, agency: string, day: DayType, days: readonly DayType[], holidayWeek: string | null) => `Atlas has no ${dayInSentence(day)} figures for a route matching "${route}" at ${agency}; it has ${joinList(days.map(dayInSentence))} figures: call again with one of those days.${holidayWeek ? ` The week it reads (${holidayWeek}) has a public holiday, so a route that runs on only one weekday can be missing.` : ''} Never say it doesn't run on ${dayPlural(day)}.`,
  // CIV-7293 (#2299): no service on a day (noServiceDay.ts): never, or only on the date read, when other weeks have some.
  routeNoServiceThatDay: (route: string, agency: string, day: DayType, days: readonly DayType[], date: string | null) => `${date == null
    ? `Route "${route}" doesn't run on ${dayPlural(day)} at ${agency}: its schedule has no ${dayInSentence(day)} trip of it in the week Atlas reads or in the ordinary weeks Atlas checks after it (up to 8). Say so plainly, as its current schedule.`
    : `Route "${route}" has no service at ${agency} on ${date}, the ${dayInSentence(day)} Atlas reads, but its schedule has trips of it on other ${dayPlural(day)}. Atlas has no figures for those. Say both, and never say it doesn't run on ${dayPlural(day)}.`} Atlas has its ${joinList(days.map(dayInSentence))} figures: call again with one of those days for them.`,
  // CIV-7331 (#2306): the other route a name also fits that day (Galveston's 1-3-4-2 on a Saturday, asked for the 1).
  similarRoute: (route: string, day: DayType, similar: string | null) => (similar ? ` Atlas has ${dayInSentence(day)} figures for ${similar}, listed as its own route: name it too, and call again with it for them. They are that route's figures, never route "${route}"'s.` : ''),
  agencyNoServiceThatDay: (agency: string, day: DayType, date: string | null) => date == null
    ? `${agency} runs no service on ${dayPlural(day)}: its schedule has no ${dayInSentence(day)} trip on any route in the week Atlas reads or in the ordinary weeks Atlas checks after it (up to 8). Say so plainly, as its current schedule.`
    : `${agency} has no service on ${date}, the ${dayInSentence(day)} Atlas reads, but its schedule has trips on other ${dayPlural(day)}. Atlas has no figures for those. Say both, and never say it doesn't run on ${dayPlural(day)}.`,
  nearNoServiceThatDay: (day: DayType, date: string | null) => date == null
    ? `none: this route doesn't run on ${dayPlural(day)}`
    : `none on ${date}, but it runs on other ${dayPlural(day)} (never say it doesn't run on ${dayPlural(day)})`,
  /** CIV-7155: a route near a place that Atlas has no figures for on the day asked: its hours, and its schedule in the part of the day, say the same. */
  nearNoHours: (day: DayType) => `none: Atlas has no ${dayInSentence(day)} hours for this route (never say it doesn't run then)`,
  nearNoFigures: (day: DayType) => `Atlas has no ${dayInSentence(day)} figures for this route (never say it doesn't run then)`,
  /** CIV-7155: a route asked for at a stop where Atlas has no departure of it that day, and can't tell why. */
  stopNoDepartures: (route: string, day: DayType, here: readonly DayType[]) => `Atlas has no ${dayInSentence(day)} departures of route "${route}" from this stop${here.length ? `; it has ${joinList(here.map(dayInSentence))} ones here: call again with one of those days` : ''}. Say only that: never say why, or that the route doesn't run on ${dayPlural(day)}. route_frequency gives what Atlas has for the whole route.`,
  // CIV-6292: a route out for a break; `status` is the website search's own words (stoppedRouteText).
  routeStopped: (agency: string, route: string, status: string) => `${agency}'s ${route}: ${status}. The agency's own schedule file shows it running again from that day, and Atlas has no figures for it until then: say it isn't running now and the day it's back, and give no figure. The file doesn't say why it stopped, so give no reason, and never say the route has ended or doesn't exist.`,
  routeMayBeMissing: (holidayWeek: string) => ` The week Atlas reads (${holidayWeek}) has a public holiday, so a route that runs on only one weekday may be missing.`,
  /** CIV-7723 (Strategy, 2026-12-27): a route on no day of a holiday week may be back after it (Hamilton 42 on Saturdays), so its absence proves nothing. */
  routeNotInHolidayWeek: (route: string, agency: string, holidayWeek: string) => `No route matching "${route}" runs at ${agency} in the week Atlas reads (${holidayWeek}), which has a public holiday. It may be out for the holidays, run only on a day the holiday took out, or not be in the schedule at all: Atlas can't tell which. Say only that Atlas has no figures for it in that week, and never say the route doesn't exist or has ended.`,
  /** After it, where find_route lists every route the agency has that week. */
  findRouteAllThatWeek: 'The routes listed are all the ones Atlas has for that week.',
  closestNames: (names: readonly string[]) => (names.length ? ` Closest: ${names.join('; ')}. Call again with one of them if it's the one meant.` : ''),
  noStopMatchClosest: 'No stop name matches every part of that. The closest stop names are in closest: ask which one is meant, or call again with one of them.',
  // #1670 (CIV-5359): an agency left out or sent empty.
  // CIV-5525 (#1716): which figure the answer gives, for the AI; moved here from tools.ts as figureNote, not figure.
  // Atlas-Internal#1838, #1823 (round b3): a list answer named a few of its rows as if they were all, and added one it lacked.
  // CIV-6644 (#1757, #1822, #1828): a list answer names every group it must cover, with each count, before the rows, so a
  // route in a second list (left out by the map's rule, part of the period) is not dropped.
  mustCover: (groups: readonly { count: number; what: string }[]) => `Your answer must name every route in these groups, each with its count: ${groups.filter(g => g.count > 0).map(g => `${g.count} ${g.what}`).join('; ')}. Check your answer against these counts before you give it.`,
  giveEveryRow: (n: number, what: string) => `Give all ${n} ${what} listed here, not a few of them: a short list reads as the whole list. Name none that isn't listed. If you leave one out, name it and say why.`,
  // CIV-5967 (Ryan, 2026-12-15, picked 1; format: "Starts at X Then every X minutes from X to X").
  scheduleFirst: "Answer how often it runs with each part of the day's schedule, in its own words and times: \"At\" names the earlier bus or buses in that part of the day, and only \"Starts at\" means the direction's first of the day. \"Shared stretch\" is where its branches run together; each branch's own line is in cardLines. A direction's times are read at its readAt stop, so they can differ from its first stop's (directionSpans). map is how Atlas's map colours and filters the route: give anything in it, its meaning and warning included, only when asked how the map shows the route or what it filters at, and never volunteer that a part of the day is graded or counted as some other figure. In map, waitMinutes is the typical wait the map uses.",
  standardsFigures: (typical: string) => `figures are each tested part of the day's schedule in plain words, in the order they were tested: give those first. The first figure in each why line is ${typical}, the one the standard is tested on.`,
  // CIV-5869: each count names its wait basis beside its headline, so a History count and today's count are not relayed as one measure (TTC AM peak: network_history's 84 of 172 for 2026 read against routes_at_frequency's 100 of 187 today).
  routesAtFrequencyFigure: (typical: string) => `Give each route's schedule, in its own words and times. A row's map is how Atlas's map colours and filters the route: give it only when asked about the map. The wait on it is ${typical}, and meeting is counted on that typical-wait basis, less any route whose longer waits fail the map's filter (those are listed as left out by the rule): give its count as today's typical-wait count, never as the same measure as network_history's slowest-wait counts for past years.`,
  networkHistoryFigure: (grade: string) => `${grade} Each year's routes meeting the bar and routes with a frequency are counted on that slowest-wait basis, from the routes History holds that year only: give them as History's counts for that year, never as today's totals or as the same measure as routes_at_frequency's typical-wait count for today.`,
  historyFigure: (grade: string, older: boolean) => `${grade}${older ? ' Except the schedules named as read the older way.' : ''} The map's frequency filter can keep a route at a slower tier than its figure; today's row says so where it does, as route_frequency's answer does.`,
  // #1707: a value a tool can't use is an error that names the argument and what it takes, never replaced or clamped.
  badArgument: (arg: string, value: unknown, takes: string, leaveOut = true) => `${arg} ${JSON.stringify(value)} can't be used: ${arg} takes ${takes}. Call again with a value it takes${leaveOut ? `, or leave ${arg} out` : ''}.`,
  // #1709 (CIV-5506): what a conflicting argument changed, said in the answer.
  conflictNowDay: (day: string) => `day ${day} was used for the figures; "now" gave only the part of the day and the time. Say so, and that today's own day type may differ.`,
  conflictIgnored: (args: readonly string[], why: string) => `${args.join(' and ')} ${args.length === 1 ? 'was' : 'were'} not used: ${why}. Say so if the question relied on ${args.length === 1 ? 'it' : 'them'}.`,
  dayAsPeriod: (day: string, periods: readonly string[]) => `"${day}" is a day type, not a part of the day: pass it as day, and period as one of: ${periods.join(', ')}.`,
  // #1710 (CIV-5488): a list cut short says how many were left out and how to see them, never a silent cut.
  // #1710 (D14): routes the day lists with no first or last trip can't be tested against a cutoff.
  routesWithNoTimes: (n: number) => `${n} of routesOnDay ${n === 1 ? 'has' : 'have'} no first or last trip on this day and can't be tested against the time asked; ${n === 1 ? 'it isn\'t' : 'they aren\'t'} in routes.`,
  // #1710 (D7, D8): stop_now's stops of the name it read with no arrivals, and ones past its cap.
  stopsNoArrivals: (n: number) => `${n} other ${n === 1 ? 'stop' : 'stops'} of this name had no arrivals in the next hour, so ${n === 1 ? 'it isn\'t' : 'they aren\'t'} listed.`,
  stopsNotRead: (n: number, cap: number) => `${n} more ${n === 1 ? 'stop' : 'stops'} of this name past the first ${cap} ${n === 1 ? 'wasn\'t' : 'weren\'t'} read; ask with a route or a stop_id to read one.`,
  moreLeftOut,
  // CIV-6396: the stops a place matched past the names listed are read too; only their names are left out.
  // CIV-6396: the cut lists count distinct stop or route names, so the notes say names.
  matchedStopsMore: (left: number) => `${left} more stop ${left === 1 ? 'name matches' : 'names match'} this place; the stops under ${left === 1 ? 'it are' : 'them are'} read too, but ${left === 1 ? 'that name is' : 'those names are'} not listed here.`,
  otherStopNamesMore: (left: number) => moreLeftOut(left, left === 1 ? 'stop name matches the words asked for and is' : 'stop names match the words asked for and are', "ask with more of the stop's name to narrow it"),
  routeNamesMore: (left: number) => moreLeftOut(left, left === 1 ? 'route name of this agency holds these words and is' : 'route names of this agency hold these words and are', 'call find_route with the agency for its routes'),
  agenciesInRouteNamesMore: (left: number) => moreLeftOut(left, left === 1 ? 'agency has a route name holding these words and is' : 'agencies have route names holding these words and are', 'call again with a region or country to narrow it'),
  giveAgency: 'No agency was given. Call again with agency set to the agency\'s name or short name, such as "TTC"; list_agencies finds it.',
  // #1634: an argument the tool doesn't take.
  ignoredArguments: (names: readonly string[]) => `${names.map(n => `"${n}"`).join(', ')} ${names.length > 1 ? 'aren\'t arguments' : 'isn\'t an argument'} of this tool, so the answer doesn't use ${names.length > 1 ? 'them' : 'it'}. Say so if it mattered to the question, and call again with the tool's own arguments.`,
  // #1634: the agency-wide ranking is whole-day only.
  // CIV-5688 (Atlas-Internal#1771): the ranking's week is the agency's; each route's figures count the days it ran and was recorded in it.
  rankingWeek: 'This week is the agency\'s recorded week. Each route\'s figures count only the days that route ran and was recorded in it, so a route asked about on its own gives its own days (a weekday express reads Monday to Friday). Say which days when you compare a route\'s answer with this ranking.',
  rankingWholeDay: (period: string) => `The agency-wide ranking is for the whole day only; Live has no ranking by part of the day, so ${period} isn't applied here. Say so, and for ${period} ask about one route with period.`,
  routeNotHere: (wanted: string | null, name: string, servingHere: readonly string[]) => `Route ${wanted} doesn't stop at ${name}${servingHere.length === 1 ? `; the route that does is ${servingHere[0]}` : servingHere.length ? `; the routes that do are ${servingHere.join(', ')}` : ''}. Atlas gives no figure for ${wanted} here: say it doesn't stop here, and give no other route's figure as ${wanted}'s.`,

  // route_history and network_history
  noHistory: "Atlas's History has no data for this agency.",
  // CIV-5382 (#1655, stress3 W43): "which agencies does Atlas have history for" had no tool to answer it.
  liveList: `This lists every agency ${PAGE_NAMES.liveProduct} records on this server. recording: its vehicles are being recorded now; paused: nothing new is being recorded (route_reliability may still have a recorded week). The dates are the first and last day of the recordings Atlas keeps, not when Live began. An agency not listed has no Live recordings here. Asked what data Live has for one of them, also call route_reliability for that agency with no route: it names the routes recorded and the ones held back, with why.`,
  historyList: "This lists every agency Atlas's History has on this server, with the first and last year it has a schedule for; some years between may be missing (network_history lists them). An agency not listed has no History here.",
  noHistoryRoute: (routes: number | undefined, route: unknown) => routes == null
    ? `Atlas's History has no route matching "${route}" for this agency.`
    : `Atlas's History has ${countOf(routes, 'route')} for this agency, none matching "${route}".`,
  // #1951: the note gave a cause (the edge-of-period rule) that didn't hold for TTC 504 Late, which runs every 10 until 2 AM.
  // CIV-4539 (HD2): today's first and last trips and whether it runs in the evening, from the current schedule.
  historyToday: 'todaysService is the current schedule\'s first and last trips on this day, as route_frequency gives them: give them with today\'s row.',
  routeHistory: 'A summary of the years ("every 7 except in 2023") must hold for every schedule listed, the newest included. Each schedule is one Atlas kept from that time; a part of the day with no figure is left out. Older schedules may lack weekend figures. A History figure for the current schedule can differ from route_frequency\'s for the same part of the day: give both and say they disagree, with no cause. A single figure for today is the map\'s grade, the route\'s slowest regular branch or direction: a stretch several branches share can run more often (route_frequency\'s card lines give it), so don\'t set the two against each other as a change.',
  // GitHub #1515 (CIV-4851): History schedules saved before History v2 hold one direction's own wait per part of the day,
  // an older reading, not the map's grade (Brampton 1 weekday Evening: 20 in History's Dec 2026, 37 on the map today).
  historyOlderReading: (schedules: string) => `These schedules were read the older way: each figure is one direction's own wait in that part of the day, not the map's grade, so it can be shorter than route_frequency's figure for the same schedule: ${schedules}. Say so beside any of their figures you give. Where the newest is one of them, today's row gives the map's figure for the current schedule: give that as today's figure.`,
  // CIV-4791: route_history with from_date / to_date, and agencies with no History
  // CIV-4986 (Atlas-Internal #1541): schedule_changes answered for OC Transpo without saying History has nothing for it, and three
  // answers offered a year-by-year history Atlas can't give.
  changesNoHistory: (agency: string) => `Atlas has no History for ${agency}: this comparison of two schedules is the only past one it has. Say so if asked about earlier years, and give no year-by-year history.`,
  // #1567 (CIV-5094): with no comparison too, "this comparison is the only past one" contradicted "no comparison was built".
  changesNoPast: (agency: string) => `Atlas has no History for ${agency} and no schedule comparison, so it has no past schedules for it: only today's schedule (route_frequency). Say so if asked about changes or earlier years, and name no change.`,
  noHistoryAgency: (agency: string) => `Atlas has no History for ${agency}, so it has no past schedules to compare. It has today's schedule only: use route_frequency for today's figures, and say the earlier date can't be answered. Give nothing about the route's past from your own knowledge, even labelled as yours: no dates, no reasons and no earlier routes.`,
  historyTwoDates: "comparison names the schedule Atlas used for each date asked, by its exact date (scheduleDate), and says in match whether it is the exact date asked or the nearest Atlas has: say which, with each date. A schedule marked partial has no figure for the parts of the day it names: say so, and give no change for them. byPartOfDay gives both figures and the server's change in minutes (changeMinutes, negative is a shorter wait) with its direction (more often, less often, same): give them as written, never work out a change yourself. A side marked 'carried from earlier schedules' has no schedule kept for that year (older History saved one only when the route's frequency changed): say each part of the day is the earlier schedule's figure, named in fromCarriedFrom or toCarriedFrom. Where a row has measuresDiffer (direction 'not comparable', changeMinutes null), only one schedule stores a shared main stretch, so the slowest waits can't be compared: give both figures as written and the change sentence, which is the main stretch's, and never work out a change between the slowest waits. The change is between the figures' slower numbers (the grade), and the range shown ('every 8–16 min') is explained in historyRange.",
  // CIV-6628 (Ryan, 2026-12-21, picked 1): a figure far from both neighbouring schedules is given, with no claim.
  historyNoClaim: (ratio: number) => `Each noClaim row is a part of the day whose figure jumps from both neighbouring schedules (before and after): its wait is more than ${ratio} times both of theirs, or less than 1/${ratio} of both. Atlas makes no claim for it: give the figure as written, say it jumps between its neighbours and that Atlas can't vouch for it, and give no reason for the jump (a disruption, a data error or a real change are all guesses).`,
  historyRange: "A range such as 'every 8–16 min' is a route with a busier shared main stretch and slower branches: the first number is how often buses come on the shared stretch, the second is the slowest regular wait, which is the figure the map's grade and the change use. A schedule shows a range only where its data holds a shared-stretch figure for that route, so one schedule can show a range and the next, or an earlier one, a single number: the data gives no reason for that, so give none (TTC 29 shows a range in 2024 and 2026 and a single number in 2025). Do not read a jump between a range and a single number as a change in service.",
  networkNotPublished: "Atlas's History has this agency, but its whole-network view isn't published yet. Use route_history for each route asked about.",
  noNetworkDayFigures: (dayType: string) => `Atlas's History has no ${dayType} figures by part of the day for this agency${dayType === 'Weekday' ? '' : '; it has Weekday ones'}.`,
  networkHistory: "Only the years listed: Atlas's History has no schedule for this agency in other years. routesWithFrequency counts the routes History has a frequency for in this part of the day that year. Others may have run a few trips or none: History can't tell which, so never call it the number of routes running. A higher or lower count, or share of it, doesn't by itself mean more or less service, because History may just hold more figures one year than another. A route carried from an older schedule hadn't changed since. The newest year counts only the routes History holds a schedule for in that year, so it can list fewer routes than run today (#2235): give its routesWithFrequency as History's count, never as the agency's route total. Route numbers can change between years, so a route that leaves one year and one that joins may be the same service. sincePreviousYear names the routes that meet the bar that year but didn't in the last earlier year listed with figures, and those that stopped, with two kinds named apart: the NoService lists are routes History recorded with no trips in this part of the day in one of the two years, so say they had no service; the NoFigure lists are routes it has no figure for that year, so say only that: they may still have run, so it is neither a cut nor an addition; take any \"new\" or \"dropped\" route from its other lists, not from comparing the lists by hand. For today's schedule use routes_at_frequency; its figure can differ.",

  // routes_by_hours
  // CIV-5509 (#1711 E4): two filters no route can meet together.
  startsAfterEndsBefore: (startsAfter: string, endsBefore: string) => `starts_after ${startsAfter} and ends_before ${endsBefore} can't both hold: a route can't start after ${startsAfter} and also end before ${endsBefore}, which is earlier. Call again with a starts_after earlier than ends_before.`,
  afterMidnight: 'A last trip after midnight counts as that night, not as early.',
  // Atlas-Internal#1895: 35 TTC night routes came back with no times and no word why.
  runsAllNight: 'A route marked runsAllNight runs all night, so it has no first or last trip of the day: say it runs all night.',
  // CIV-5510 (Atlas-Internal#1712 F4): TTC 301 and the other all-night routes read "starts after 7 AM" with no first or last trip.
  occasionalByHours: 'The occasional routes listed apart from the rest also fit: school runs, rush-hour trips or a few trips a day. Say how many there are, apart from the main list.',
  startsAfterAllNight: 'The routes in allNightRoutes run all night: they have no first or last trip, so they are left out of routes and never "start after" a time. Say so beside the list.',

  // schedule_changes
  // CIV-5965: Spokane (14 years of History, no comparison) answered with nothing, so the AI said Atlas had no past schedules.
  noComparison: "Atlas has not built a comparison of this agency's two latest schedules, but its History holds its past schedules: use network_history for the whole network year by year, and route_history (with from_date and to_date for two dates) for a route. Say the change list isn't built, then give History's figures; never say Atlas has no past schedules.",
  // CIV-5243: schedule_changes for one route.
  changesRouteAdded: 'Added: it runs in the newer schedule, not the older one.',
  // #1650 (CIV-5377): an added or removed route's trips, and a route History doesn't have that the comparison names.
  changesAddedRemovedTrips: 'tripsPerDay is the route\'s trips on the day it ran: the older day for a removed route (the trips it lost), the newer day for an added one.',
  // CIV-5869: only frequencyChanges is paged; the added and removed lists are the whole comparison on every page.
  changesAddedRemovedWhole: 'routesAdded, routesRemoved and routesAddedOrRemovedTrips cover the whole comparison, on every page: only frequencyChanges is paged by offset and limit (shown). Don\'t read the same added or removed routes on a later page as new changes.',
  historyRouteInComparison: (route: string, kind: 'added' | 'removed', before: string, after: string) => ` schedule_changes lists route ${route} as ${kind} between ${before} and ${after}: it runs in the ${kind === 'removed' ? 'older schedule, not the newer one' : 'newer schedule, not the older one'}, and History's readings don't include it, so Atlas has no year-by-year history for it. Say so beside its schedule_changes figures.`,
  changesRouteRemoved: 'Removed: it runs in the older schedule, not the newer one.',
  /** Atlas-Internal#2074. */
  changesRouteUncounted: (day: string) => `The comparison counts no trips for it on either ${day} date it reads, so it can't say whether it changed: it was not added or removed. Call route_frequency for today's service.`,
  changesRouteNoneCounted: (day: string) => `The comparison counted no trips for it on the newer schedule's date, but today's ${day} schedule runs it: not a removed route.`,
  // CIV-1612 (Atlas-Internal#1612): 505 Late read "every 30 → every 10" while route_frequency keeps it at ≤60 on the map.
  changesPartPeriodGrade: "This part of the day runs only part of its hours on one side, so the change is given in the route card's words (before, after). The map grades such a period by its waits including the start or end of the period, which these figures don't hold: give no map grade for it, and don't call the change better or worse: say both parts (more or less often while it runs, and the hours it gained or lost). For today's grade call route_frequency (filter.keptAt).",
  // CIV-1612: YRT 360 read as removed while it runs on Sundays; the comparison is one day type.
  changesRemovedOtherDays: (day: string) => `routesRemoved compares ${day} service only. runsOtherDays names the removed routes that still run on another day today: say they were removed on ${day}s, not that they stopped.`,
  /** Atlas-Internal#2074: the comparison counts one date of each schedule, so a route running only some weekdays can read as none. */
  changesRemovedSameDay: (day: string) => `runsSameDayToday names routes listed as removed that today's ${day} schedule runs. The comparison counts trips on one date of each schedule, so a route that runs only on some dates can read as 0 trips. Say each runs on ${dayPlural(day as DayType)} in today's schedule (route_frequency gives how often), and never that it was removed, cut or ended.`,
  changesRouteUnchanged: 'No change in this schedule.',
  changesRouteChanged: (n: number, day: string) => `Its frequency moved a step on Atlas\u2019s scale in ${n} ${n === 1 ? 'part' : 'parts'} of the day on ${day}s, listed in frequencyChanges.`,
  changesRouteNoStep: (day: string) => `Its frequency didn\u2019t move a step on Atlas\u2019s scale in any part of the day on ${day}s, the one day type this comparison reads: it may have changed on another day type. Its times may still differ slightly: call route_frequency for its own figures.`,
  // CIV-5510 (Atlas-Internal#1712 F1): rows marked sameOnTheMap changed in minutes but not on the map's scale (TTC 29: every 10 min both sides, wait 8 to 9).
  changesRouteSameOnMap: (day: string) => `No step change on the map\u2019s scale on ${day}s, the one day type this comparison reads: the rows in frequencyChanges (sameOnTheMap) show the same grade before and after, and only their waits differ slightly. Don\u2019t say its frequency moved a step.`,
  changesSameOnMapCount: (n: number) => `frequencyChangeCount counts only the changes that move a step on the map's scale. ${n} more ${n === 1 ? 'row is' : 'rows are'} listed with sameOnTheMap: the same grade before and after, a small difference in wait: they are not step changes.`,
  changesRouteNotInComparison: (route: string) => `No route named ${route} is in either schedule this comparison reads. Check the route with route_frequency.`,
  staleComparison: 'This comparison is between schedules as of those dates. The agency may have changed its schedule since, so before saying a route was removed or cut, check route_frequency for today\'s schedule.',
  changesHowToRead: "Asked what changed, give frequencyChangeCount, the changes that move a step on the map's scale, and the smaller ones (sameOnTheMap) apart. before and after are Atlas's frequency grades, so call them that, never minutes between vehicles: the route's slower direction and quietest part, as the map colours it. waitMinutes gives the typical waits behind them: a small change in wait can cross into the next grade. tripsPerDay is the route's trips that day. A big grade change with about the same trips usually means one long gap or a branch end, not a cut: check route_frequency's 'shown' before calling it one.",

  // liveNowTools.ts
  liveNotCovered: (a: { name: string }, held = false) => `${liveLead(a, held, "doesn't cover")}, so it has no arrivals for right now there. It has the published schedule (stop_frequency).`,
  liveUnreadable: (a: { name: string }) => `${LIVE} couldn't read ${a.name}'s arrivals just now, so it has no figure for right now. Offer the published schedule (stop_frequency).`,
  routeNotAtStop: (route: string, stop: string, nearest: boolean) => `Route ${route} doesn't stop at ${stop}, so Atlas has no arrivals for it here.${nearest ? ` The closest stops it uses are in routeStopsNearest, with how far each is: call again with one of them.` : ''}`,
  noArrivals: (wanted: { name: string } | null | undefined) => `The agency's predictions in ${LIVE} show no ${wanted ? `route ${wanted.name} ` : ''}arrivals at this stop in the next hour.`,
  stopNowReading: 'Give the time of the reading with the figures. This reading only looks ahead: asked whether a vehicle has just passed, call route_now, which gives each vehicle\'s last stop passed. For bunching and gaps along the whole route now, use route_now.',
  vehiclesNotRecorded: (a: { name: string }, held = false) => `${liveLead(a, held)}, so Atlas has no count of vehicles out now. It has the published schedule (buses_needed gives the vehicles the schedule needs, where Studio has built it).`,
  vehiclesPaused: (a: { name: string }) => `Atlas's recording of ${a.name}'s vehicles is paused, so it has no count of vehicles out now. Offer a recorded week only if route_reliability has one, or the published schedule (buses_needed).`,
  noNetworkCount: (a: { name: string }) => `Atlas records ${a.name}'s vehicles, but it has no network-wide count of vehicles out now for it. For one route right now use route_now; for past weeks, route_reliability and route_bunching.`,
  vehiclesUnreadable: (a: { name: string }) => `Atlas records ${a.name}'s vehicles but this server can't read the current recordings yet, so it has no count for right now.`,
  noVehicleCount: (a: { name: string }, asOf: string | null | undefined) => `Atlas has no current count of ${a.name}'s vehicles${asOf ? ` (the latest is from ${asOf}, too old to call current)` : ''}, so it has no figure for right now.`,
  vehiclesNowReading: 'Give the time of the reading with the figure. For how one route is running now (gaps, bunching), use route_now; for the vehicles the schedule needs, buses_needed.',
  routesNotRecorded: (a: { name: string }, held = false) => `${liveLead(a, held)}, so Atlas has no figures for how its routes are running. It has the published schedule (route_frequency).`,
  routesPaused: (a: { name: string }) => `Atlas's recording of ${a.name}'s vehicles is paused, so it has no current readings and no figures for right now. Offer the published schedule (route_frequency), or a recorded week only if route_reliability has one.`,
  routesServerUnreadable: (a: { name: string }) => `Atlas records ${a.name}'s vehicles but this server can't read the current recordings yet. Offer the latest recorded week (route_reliability, route_bunching).`,
  routesUnreadable: (a: { name: string }) => `Atlas records ${a.name}'s vehicles but can't read its current recordings yet, so it has no figures for right now. Offer the latest recorded week (route_reliability, route_bunching).`,
  noStopList: (s: { name: string }) => `Atlas has no stop list for route ${s.name} here, so it can't place vehicles on it.`,
  // #1561 (CIV-5087): route_frequency for TTC 29 gave its last trip with no word that Live has no recordings of it, so answers to "how late does it run" couldn't say it was the schedule only.
  scheduleNotRecorded: (route: string) => `${LIVE} doesn't record route ${route}, so Atlas has no figures for how it actually runs: these are the published schedule's figures only. Say so beside them.`,
  routeNotRecorded: `Atlas has no current reading for this route: ${LIVE} doesn't record it, so it has no figures for right now. Offer the published schedule (route_frequency).`,
  noRouteReading: (asOf: string | null | undefined) => `Atlas has no current reading for this route${asOf ? ` (the latest is from ${asOf}, more than ${LIVE_STALE_SEC / 60} minutes ago)` : ' in the last half hour'}, so it has no figures for right now. Offer the latest recorded week (route_reliability, route_bunching).`,
  // Round 4 L9, RN3: asked how late the 504 and 505 were running right now, answers gave route_now's gaps and no late share.
  // CIV-5765 (Ryan, 2026-12-14: "instead of justs aying its not running right now").
  routeNoTripsNow: (line: string) => `${line} (Live's own line: the route's schedule has no trip under way now, or none in this part of the day). Say it isn't running right now, with the next trip's time where the line gives it; give no scheduled figure from another time of day.`,
  routeNowReading: 'Give the time of the reading with every figure. These figures cover the last half hour only; for how the route usually runs, use route_reliability or route_bunching. route_now has no lateness figure (how far behind schedule): asked how late a route is, say Atlas has none for right now, then give route_reliability\'s late share for the latest week, naming that week\'s dates.',
  // Atlas-Internal#1812 (CIV-5353 b3): a vehicle marked standing read as a stalled car; standing can mean a terminal, a hold or out of service.
  standingVehicle: (minutes: number) => `A vehicle marked standing has not moved in ${minutes} minutes. Standing can mean a terminal, a hold, or out of service: say one of those may be why it stands, and never read it as a stalled vehicle.`,
  // Atlas-Internal#1793 (CIV-5353 b3): every label read as the Live map's own; the last stop passed is from the recordings, the next stop is the vehicle card's own.
  // Atlas-Internal#1811: asked where a route's vehicles are, answers gave areas or counts and left the vehicles out.
  vehiclesEach: "Asked where this route's vehicles are, or where the person's own is, list every vehicle in vehiclesWhere, by direction and front of the line first: its last stop passed, how many minutes ago, and its next stop. Never give only counts or areas, or offer the list for later. Atlas can't tell which vehicle is the person's: asked for theirs, say so and ask which stop they are at and which way they are going.",
  vehicleStopSources: `lastStopPassed comes from ${LIVE}'s recordings over the last half hour, while nextStop (or atStop) is the stop ${LIVE}'s vehicle card shows: the two do not come from the same place. Give each with its source, and never say every label is just as ${LIVE} shows it.`,

  // liveTools.ts
  // #2305 (CIV-4500): asked how late TTC 29 runs, an assistant gave only its schedule and never said Live doesn't record the 29.
  liveRoutesOnly: (a: { name: string }, route: unknown) => `${LIVE} doesn't record "${route}" for ${a.name}, so Atlas has no figures for how it ran; say so. routesWithFigures lists the routes with figures; limits lists every route ${LIVE} records.`,
  noLiveRoute: (id: unknown) => `${LIVE} has no figures for route ${id} yet.`,
  liveNotRecorded: (a: { name: string }, held = false) => `${liveLead(a, held)}, so Atlas has no figures for how its routes actually ran. It has the published schedule (route_frequency).`,
  // CIV-5955: route_speed and network_slow_spots for an agency Live doesn't record, or whose figures this link may not read.
  speedNotRecorded: (a: { name: string }, held = false) => `${liveLead(a, held)}, so it has no figures for how fast its routes actually ran. It has the published schedule (trip_time).`,
  liveNoFiguresYet: (a: { name: string }) => `${LIVE} records ${a.name} but has no figures for it yet. It has the published schedule (route_frequency).`,
  /** Atlas-Internal#1560: routes Live records but publishes no route figures for, so the ranking leaves them out. */
  recordedNotRanked: (n: number) => `${LIVE} records these ${n} routes too, but publishes no route-by-route figures for them, so they are not ranked here and Atlas has no figures for how each ran. Say so when you give the ranking's count beside the routes Live records.`,
  /** Atlas-Internal#1569: some departures leave in pairs 2 minutes apart, so hours ÷ departures reads shorter than the wait. */
  closePairs: `Some trips here leave in pairs ${CLOSE_PAIR_MAX_MINUTES} minutes or less apart, so dividing the hours by the departures gives a shorter wait than the wait at the stop.`,
  noLiveRanking: 'Atlas has no ranking of recorded routes for this agency.',
  // #2319 (CIV-4542): an assistant called 512 the only route that got worse, from rows it read by hand at two cutoffs.
  /** Atlas-Internal#2063: the parts of the day were listed and the one that moved most was never named. */
  lateMovedMost: 'movedMost names the part or parts of the day whose late share changed most from last week to this week, every day of both weeks counted. Asked whether the route is getting better or worse, say which part moved most, with both shares.',
  lateMoreThanLastWeek: 'Every route here that was late more often this week than last week, at the standard cutoffs. Name each of them before saying a route was the only one; figures for one route at another cutoff can differ.',
  // #2320 (CIV-4540): an assistant said every late Kingston 2 stop was on Division Street and about a minute late, from one part of the day's list and the direction's name.
  /** CIV-4902 (round 5 L5): a one-period answer's late stops are that period's only, not the route's. */
  // CIV-5534 (Atlas-Internal#1719): a part of the day asked for that has no figure on the route says so and lists the parts that do.
  partOfDayMissing: (asked: string, have: readonly string[]) => `Atlas has no ${asked} figure for this route: Live has no recorded week for that part of the day here.${have.length ? ` It has figures for: ${have.join(', ')}. Call again with one of them, or with no period for all.` : ''}`,
  // CIV-5478: a part of the day the route has too few trips in (fewer than MIN_SCHEDULE_DEPARTURES on its busiest day).
  fewTripsParts: (parts: string) => `Atlas shows no figures for ${parts} on this route: it has fewer than ${MIN_SCHEDULE_DEPARTURES} trips there on any recorded day. Say so; don't give figures for it.`,
  reliabilityOnePart: (part: string) => `This answer reads ${part} only, as asked: its late stops are ${part}'s. Atlas records late stops for every part of the day; called without a period, route_reliability lists them all. Don't say a stop is late only in ${part}.`,
  // CIV-4902 (round 5 L9): a midday late share was given as "weekday midday"; the figures count every recorded day.
  reliabilityDays: 'Every figure here counts every day of the recorded weeks (the dates listed), weekends included: Atlas has no weekday-only figure. Say so when you give a part of the day.',
  // CIV-5492: a file with weekday blocks (CIV-5237) has weekday-only figures beside the every-day ones.
  reliabilityDaysWithWeekdays: "Each part of the day's main figures count every day of the recorded weeks (the dates listed), weekends included; its weekdays block gives the same weeks over Monday to Friday only. Say which you give.",
  // CIV-5166 (Atlas-Internal#1597): TTC 501 evening's late stops counted 684 departures beside the route's 574 this week.
  // CIV-5280 (Atlas-Internal#1639): NFTA ended 2026-12-05 and read as current.
  scheduleEndedRecently: (n: number) => `${n === 1 ? 'its schedule has' : 'their schedules have'} ended. Atlas still shows ${n === 1 ? 'its' : 'their'} figures for ${ENDED_SCHEDULE_HIDE_DAYS} days after the end, as the ended schedule's: say ${n === 1 ? 'it has' : 'they have'} ended before giving any figure.`,
  // CIV-5282 (Atlas-Internal#1641): STM's credit was given for REM, whose licence asks for none.
  /** CIV-5282 (Strategy, 2026-12-25): Fairfax Connector's credit reads as advice to visit a web page. */
  creditOwnWords: (agencies: readonly string[]) => `${joinList([...agencies])}: this is the credit the data's licence requires, in its own words and with its own link, not advice to the person. The rule against giving agency web pages doesn't apply to it.`,
  creditForOnly: "Each credit is for the agencies creditFor names with it, only: the other agencies here ask for no credit, so give none for them and never one agency's credit for another.",
  lateStopsDays: "Each part of the day's lateStops count every good recorded day in lateStopsDays (both weeks together), while thisWeek and lastWeek count one week each, so a stop's departures can be more than the route's late.departures for one week. Compare a stop's lateShare with the route's, never its departures.",
  // CIV-5494 (Atlas-Internal#1704, planner sim PS16 on SF Muni): stop shares of 70-76% beside route shares of 14-28% with
  // nothing saying why. The two count different departures.
  lateStopsVsRoute: "A late stop's lateShare is the share of departures late at that stop, and lateStops are the few stops where that share is highest, so lateness built up along the route shows there. The route's late share counts each trip once, as it leaves its first stop. So a late stop's share is usually far above the route's: say which one you give, and never call the route's share the share at its stops.",
  // CIV-5924 (#1790): shown repeats the card's whole line where the faster figure holds only part of the period.
  shownWholeCardLine: (direction: string | null, wait: string) => `This is the stop card's whole line for this part of the day${direction ? ` (${direction})` : ''}: its faster figure holds only until the time it names. The typical wait across the whole part of the day, the figure Atlas grades by, is ${wait}. Give the line as it reads, never its first figure alone.`,
  // CIV-5923 (#1792): a part of the day with trips but no gap between vehicles recorded, so null weeks aren't read as missing data.
  bunchingNoGaps: (part: string) => `${LIVE} recorded no gaps between vehicles at any stop in ${part} for these weeks (gaps are counted only where one vehicle follows another), so it gives no bunching figure for ${part}: thisWeek and lastWeek are null for that reason, not because the route didn't run. route_reliability's trip count is a separate measure.`,
  bunchingThinStops: `A worst stop marked thin counts fewer than ${LIVE_MIN_SAMPLE} departures, Live's minimum before it states a figure for a stop: say how few its departures are, and never call it the worst stop on the route on that alone.`,
  // CIV-5362 (Atlas-Internal#1673): byDirection named no week, so its figures read as this week's.
  byDirectionDays: "Each part of the day's byDirection (startShare, where bunching forms, worstStops) counts every good recorded day in byDirectionDays, not one week: give those dates with them. thisWeek and lastWeek are the route's figures for one week each.",
  lateStopsEveryPart: "lateStopsEveryPart joins every part of the day's late stops, also the parts not asked about, most delayed first; partsOfDay names the parts each stop is late in. direction is where the trips are headed, not the street the stop is on. Check any claim about every late stop (where they are, how late) against this list.",
  // #1679 (CIV-5368): TTC 504 Spadina to Sumach read "every 3 min" here and "every 5 min" on the route card's Shared stretch line, with no word why.
  combinedVsCard: (route: string, card: string, here: string, spread: { shortest: number; longest: number } | null) => `${route}'s route card reads this stretch as ${card} (its Shared stretch line), while ${route} alone reads ${here} here.${spread ? ` Its trips here come ${spread.shortest === spread.longest ? headwayAmount(spread.longest) : `${spread.shortest}–${headwayAmount(spread.longest)}`} apart.` : ''} Both read the route's scheduled trips; the card and this tool measure how often they come differently (explain_method describes each). Give both figures with that gap range, never one as the other's mistake.`,
  // #1678 (CIV-5336 Cursor round X31): two models read startShare as the share of the route's gaps that were bunched.
  bunchingStart: `startShare is for one direction's first ${BASELINE_STOPS} stops with enough gaps only (where the route starts), not the whole route: of the gaps at those stops, the share bunched or gapped. The route's own share is badShare in thisWeek and lastWeek; never give startShare as the route's. formsAt is the stretch where it forms (pattern "forms") or rises most; risePoints is how many percentage points it rises across that stretch.`,

  // atlasData/stopsNear.ts
  // #1677 (CIV-5336 U15): Line 1's 1:20 AM last trip, from its first stop, was given as the time at Bloor-Yonge.
  // #1750: routes_near "now" reads one service day, so the note names that day's field (weekdayService on a weekday).
  /** Atlas-Internal#2108, #2137. */
  nearScheduleWholeRoute: "Each schedule here is the whole route's, not the listed stop's. Where several branches of a route share these stops, vehicles come more often than it says (the Canada Line downtown: every 8 on each branch, every 4 together). Before you say which route is most frequent here, or how often one comes at these stops, call stop_frequency and give its figure, all destinations together where it has one.",
  serviceWholeRoute: (day: DayType) => `Each ${day === 'Weekday' ? 'weekdayService' : 'service'} is the whole route's first and last trips${day === 'Weekday' ? '' : ` on ${dayPlural(day)}`}, timed where each trip starts, not at these stops. Say so when you give them; for the times at a stop, call stop_frequency with that stop.`,
  within: `Counted from each matched stop. metresAway is how far the route's closest stop (closestStop) is from the nearest matched stop; give it with that stop's name, never with another stop in stops (CIV-5278).`,
  // CIV-4449 (Atlas-Internal#1366): RIPTA 20 at Elmwood & Reservoir: one row every 30, thisRoute every 15, the other trips' destinations unnamed.
  destinationsWithoutRow: (names: readonly string[]) => `Trips toward ${names.join(', ')} also leave this stop, but have no destination row above. thisRoute counts every trip of the route here, so it can read more often than any row. Say so; don't call the figures contradictory or add the rows up.`,
  // CIV-5941 (#1744): a route whose trips end at this stop leaves from it only part of the day (MiWay 70 at Kipling: mornings), which is not the route's hours.
  /** Atlas-Internal#2104: Park Street's Red Line, 12 for each branch and 6 for both, read as two figures for one train. */
  sharedLineHere: (words: string) => `with every branch that shares this stretch counted together, ${words.replace(/^Every/, 'every')}`,
  /** CIV-7045 (Atlas-Internal#2201): the 3 at 96 St read "20 trips from 11 PM–2 AM" with no word that 11 run one way and 9 the other. */
  bothDirections: (ways: ReadonlyArray<{ trips: number; towards: string | null }>) => {
    const named = ways.every(w => w.towards) && new Set(ways.map(w => w.towards)).size === ways.length;
    return `both directions together: ${named ? ways.map(w => `${w.trips} toward ${w.towards}`).join(', ') : `${ways[0].trips} one way, ${ways.slice(1).map(w => w.trips).join(' and ')} the other`}`;
  },
  /** Atlas-Internal#2087. */
  stopNightBefore: (n: number, first: string, last: string) => `${n === 1 ? `1 more departure on this day's date, at ${first}, is` : `${n} more departures on this day's date, ${first} to ${last}, are`} the end of the night before's service, before firstDeparture.`,
  stopSideSpan: `its first and last departure from this stop on this day (firstDeparture, lastDeparture). These are departures leaving this stop only: a route whose trips end here for part of the day leaves from it only in the other part, so they are not the route's own hours (route_frequency gives those)`,
  servedWithoutDepartures: (withoutDepartures: readonly string[]) => `${withoutDepartures.length === 1 ? 'Route' : 'Routes'} ${withoutDepartures.join(', ')} ${withoutDepartures.length === 1 ? 'stops' : 'stop'} here, but Atlas has no departures of ${withoutDepartures.length === 1 ? 'it' : 'them'} from this stop on this day, so it gives no figure for ${withoutDepartures.length === 1 ? 'it' : 'them'} here. Say only that: never say why, or that ${withoutDepartures.length === 1 ? "it doesn't" : "they don't"} run that day.`,
  // #1405 (CIV-4512): TTC 63 at stop 5916 was listed as "no trip leaves from this stop" beside 48 timetable departures in the
  // same answer; the route has departures here but no row on the map's stop card (the feed splits its trips at Ossington).
  // CIV-4719: with no route asked, TTC 63 at stop 5916 read "no trip leaves from this stop" while allRoutes counted its departures.
  noCardRowsHere: (routes: readonly string[]) => `The map's stop card has no row for ${routes.length === 1 ? 'route' : 'routes'} ${routes.join(', ')} at this stop, so Atlas gives no figure for ${routes.length === 1 ? 'it' : 'them'} here, but the timetable lists ${routes.length === 1 ? 'its' : 'their'} departures from this stop and allRoutes counts them. Ask with the route for its own departures.`,
  noCardRowHere: (route: string) => `The map's stop card has no row for route ${route} at this stop, so there is no card figure for it here, but the timetable lists its departures from this stop: give thisRoute.`,
  /** CIV-6221: the stop's times are all ones Atlas worked out: the stop card's explanation, word for word. */
  estimatedTimes: ESTIMATED_TIME_HINT,
  otherStops: 'These stops also match the words asked for. Name them, and ask which one is meant if the question could mean another.',
  loopsBackHere: (name: string) => `A row with loopsBackHere has trips headed back to ${name} itself (a loop), so it names no other destination.`,
  eachStop: (at: { length: number }) => `${at.length} stops share this name (often each side of the street or each platform); the figures read them together, as the map's stop card does. To ask about one of them alone, call again with its stop_id.`,

  // coverageTools.ts
  coverageCountries: (COUNTRY_LABEL: Readonly<Record<string, string>>) => `Atlas has coverage figures for ${Object.values(COUNTRY_LABEL).join(' and ')} only.`,
  noCoverage: (q: string) => `Atlas has no coverage figure for ${q}. It has one only for the metros in its coverage table: say so rather than estimating, and say which metros the table holds (metrosInTable; whichMetrosNote says how they were picked).`,
  coverageRun: 'Give the date and the rule with the figures: they come from one coverage run, not a live calculation.',
  // CIV-4902 (round 5 FC6): an answer ranked metros "highest" and "lowest" as if the share graded their service.
  // Atlas-Internal#1834 (CIV-5353 round b3 FC5): an answer ranked Canadian metros by people counts it worked out itself
  // (share times population), given as Atlas's, and left out Canada's own share and the rule for which metros are listed.
  coverageCounts: 'The table gives each metro\'s population and its shares, not a count of people near frequent service: a count worked out from them (share times population) is yours, so say so in the same sentence, and rank by the shares the table gives unless asked for counts. Give each country\'s own shares (its withinWalkOfEvery15 and withinWalkOfEvery30, over every metro it counted) with its metros, and say that metrosListed of its metrosCounted metros are listed, by the rule whichMetrosNote gives.',
  coverageNotQuality: 'The share is how many people live near frequent service, not a grade of a city\'s transit: don\'t call a metro best or worst from it.',

  // docsTools.ts
  // Round 4 EM4: asked what counts as late and bunched in Live, an answer gave the terms but not that they describe past service.
  livePastService: `${LIVE}'s late, bunched, gapped and other measures here are worked out from its past recordings (route_reliability, route_bunching), so they describe past service, not right now: say so. route_now gives the last half hour.`,
  bunchingParts: "Bunching counts both kinds of gap: bunched and gapped are its two parts, each defined here as route_reliability, route_bunching and route_now define them. Give the part a figure is for in these words, never one merged definition.",
  docsWords: "Atlas's own words from its Docs page. Quote or follow them when explaining a figure; don't add a cause they don't give. For Irregular, say too that the route does run in that part of the day: Irregular means no single frequency can be given, not that there is no service.",

  // nightTools.ts
  noNightGrades: "Atlas's published files for this agency don't carry night grades yet. Use routes_at_frequency with period late or overnight instead.",
  gradeSlowerThanCardLines: (wait: number, line: string) => `Atlas colours and filters this route by ${headwayEvery(wait)}, the typical wait on its least frequent part or direction: here the card's line ${line}. Every direction's main line on the card is more frequent. Give both, and say the map grades the route by the slower one.`,
  // CIV-6878 (Atlas-Internal#2083; Strategy's wording): Calgary 3, weekday 3-7 PM, every 8 on the map beside every 10 and 11 on the card.
  mapCountsEveryBus: (wait: number) => `Atlas colours and filters this route by ${headwayEvery(wait)}, counting every bus on the stretch its trips share. The card's lines count only the buses going to the place they name, so they read less often. Give both, and say what each one counts.`,
  nightWithoutRegularOvernight: `These routes meet the Night Service rule (counted in routesRunningThroughNight) but their Overnight has too few or too uneven trips for a regular frequency: give both readings, the night grade and the Overnight figure, and never say they run "every N" overnight.`,
  nightNotMeeting: (every: number, none: number, listed: boolean, apart = false) => `routesNotMeetingGrade: ${listed ? (apart ? 'every other route' : 'every route') : 'how many routes'} with service between 2 and 6 AM that ${listed ? "doesn't" : "don't"} run ${headwayOrBetter(every)} from ${NIGHT_HOURS_LABEL}${listed ? `, with its Overnight figure${apart ? ' (the ones at a looser grade, or with only morning trips, are listed apart)' : ''}` : '; call again with not_meeting true to name them, never from memory'}. The agency's other ${none === 1 ? 'route has' : `${none} routes have`} no Overnight service.`,
  // CIV-5510 (Atlas-Internal#1712 F6): the YRT, MiWay, Brampton and GO routes with trips after 2 AM and no frequency were called "none".
  nightSomeTripsOnly: (n: number) => `routesWithSomeTripsNoRegularFrequency: ${n === 1 ? 'a route with some' : `${n} routes with some`} trips between 2 and 6 AM but no regular frequency, so ${n === 1 ? 'it does' : 'they do'} not meet the grade. Name ${n === 1 ? 'it' : 'them'}; never say the agency has no night service while they are listed.`,
  /** CIV-7336: the routes whose only trips from 2 to 6 AM are the morning's first (Calgary: 110 on a weekday). */
  nightMorningTripsOnly: (n: number) => `Between 2 and 6 AM, ${n === 1 ? 'this route runs' : `these ${n} routes run`} only the first trips of the morning. ${n === 1 ? "It doesn't run" : 'None of them runs'} through the night: never list ${n === 1 ? 'it' : 'them'} as night service, or count ${n === 1 ? 'it' : 'them'} among the routes that run at night.`,
  /** CIV-7336: the same, where every route listed is a morning one. */
  nightAllMorningTrips: 'No route at this agency runs through the night on this day. The trips listed are the first of the morning.',
  /** CIV-7341: the card's words for night service on part of a route, and what that means for the figure beside them. */
  nightPartOfRoute: `${OVERNIGHT_PART_OF_ROUTE}. The figure holds only on that part.`,
  // CIV-5353 b3 (Atlas-Internal#1832, N17): "does any route run all night?" said yes for the one route without saying it was the only one.
  /** Atlas-Internal#2122, #2139: `n` routes that miss the grade asked but run at a looser one, up to `widest`. */
  nightLooserGrade: (n: number, widest: number) => n === 0
    ? `No other route qualifies even at ${headwayOrBetter(widest)}, the loosest grade Atlas's night rule has: say so.`
    : `routesAtLooserGrade names the ${n === 1 ? 'one other route that runs' : `${n} other routes that run`} through the night less often, up to ${headwayEvery(widest)}, the loosest grade Atlas's night rule has: name ${n === 1 ? 'it' : 'them'} too, with ${n === 1 ? 'its' : 'their'} grade.`,
  onlyNightRoutes: (n: number, of: number) => `Only ${n} of the agency's ${of} routes on this day ${n === 1 ? 'meets' : 'meet'} the rule. Say ${n === 1 ? 'it is the only one' : 'they are the only ones'} and that none of the agency's other routes does (routesNotMeetingGrade and the note on it say how the rest fall short).`,
  /** Atlas-Internal#2066: `widest` is the loosest grade, given where no route meets that one either. */
  noNightRoute: (a: { name: string }, every: number, day: string, widest: number | null) => `No ${a.name} route runs ${headwayOrBetter(every)} from ${NIGHT_HOURS_LABEL} on a ${day.toLowerCase()}${widest != null && widest !== every ? `, and none runs ${headwayOrBetter(widest)} then either, the loosest grade Atlas's night rule has: give that one` : ''}. Say this is Atlas's night rule, not a claim that nothing runs late in the evening or early in the morning: routes_by_hours gives each route's first and last trips.`,
  /** Atlas-Internal#2065: "at night" was answered from Evening and Late alone, with "I didn't check after 2 AM". */
  overnightToo: (every: number, meeting: number, someTrips: number, part = 0) => `This part of the day ends when ${periodWithHours('overnight')} starts. There, ${meeting === 0 ? 'no route runs' : meeting === 1 ? '1 route runs' : `${meeting} routes run`} ${headwayOrBetter(every)}${part > 0 ? ` all period, ${part} ${part === 1 ? 'does' : 'do'} for only part of it` : ''}${someTrips > 0 ? `, and ${someTrips} ${someTrips === 1 ? 'runs' : 'run'} some trips with no regular frequency` : ''}. Asked about service at night, give this too.`,

  // onDemandTools.ts
  // CIV-5353 b3 (Atlas-Internal#1837, OD7): "is that zone permanent?" gave its last day but not its hours.
  /** CIV-6746: zones past the ones an answer spells out, by name. */
  moreZones: (left: number, names: readonly string[]) => `${left} more ${left === 1 ? 'zone' : 'zones'}, without ${left === 1 ? 'its' : 'their'} hours here${names.length ? `: ${names.join('; ')}. Name them too` : ''}; ask with a place to get the hours there.`,
  zoneLastDay: (lastDay: string) => `This zone runs until its last day, ${longDate(lastDay) ?? lastDay}, and not after it. Give that date and the zone's serviceHours together whenever you say whether or how long it runs.`,
  // Atlas-Internal#1820 (CIV-5353 b3): a holiday rule in a zone's hoursNote read as Atlas's own finding; it is the zone data's own note, and Atlas models no holidays for fixed routes.
  zoneHolidayNote: `hoursNote is the zone data's own note, not Atlas's reading of the hours: give it as that note. Atlas models no holidays for fixed routes, so never carry a holiday rule from this note to a fixed route.`,
  noZoneOutline: 'This service has no zone outline: the map draws it as its pickup stops, counted in pickup.',
  cantPlace: (place: unknown, name: string | undefined) => `Atlas can't place "${place}" for ${name} here (it places a corner or station by the agency's stops), so these are all its zones.`,
  // CIV-4539 (OD1): the answer gave the zone asked about and left out the agency's other zones the tool listed.
  namedZoneFirst: (fallback: string, place: unknown) => `${fallback} The first zone listed is the one named "${place}"; the others are the agency's other on-demand zones. Give each one's name and hours too.`,
  noPlaceZones: 'No stop name matches every part of that place, so these are all the zones. Try a station or a street name as the stops are named.',
  // CIV-4737 (M4): a place answer listed one zone and the assistant guessed at the agency's other zones' weekend service.
  otherZonesNotListed: (count: number) => `These are only the zones for that place. ${count === 1 ? '1 other zone is' : `${count} other zones are`} not listed here (otherZones): their hours aren\'t in this answer, so say nothing about their service; ask without a place for them.`,
  // Atlas-Internal#1898
  onDemandMappedOnly: 'Atlas lists only the zones it has mapped, so this agency may run on-demand service beyond these: say so with the list.',
  noZoneNear: (name: string | undefined, within: number) => `No on-demand zone of ${name} covers that place or comes within ${within} m. Ask without a place for all its zones.`,

  // speedTools.ts
  // CIV-4539 (SP11): the answer said there was no figure but left out the routes that have one; it gives their count now.
  // CIV-4728 (W2): one route reads "on one route only ... is not it. Say so and give that route."
  speedRoutesOnly: (a: { name: string }, route: unknown, count: number) => count === 1
    ? `Atlas has speed figures for ${a.name} on one route only, listed in routesWithFigures; "${route}" is not it. Say so and give that route.`
    : `Atlas has speed figures for ${a.name} on ${count} routes only, listed in routesWithFigures; "${route}" is not one of them. Say so and give the ${count} routes.`,
  // CIV-5508 (D4): "network" is the routes with a Speed file, said with how many routes Live recorded.
  speedCoverage: (withFigures: number, recorded: number, minimums: string) => `${withFigures} of ${recorded} routes Live analysed have Speed figures; the other ${recorded - withFigures} are not in this list. ${minimums}`,
  // Atlas-Internal#1742: speeds went out with no lengths, and line ends were given as the reason for stretches with no figure.
  speedStretchRows: 'Give each stretch\'s length (metres) and trips with its speed. withoutFigure stretches have no figure for the reason in why, and none of them is at a line end: the ones at line ends are left out of the lists and counted apart, in atLineEnds.',
  speedStretchesHow: (max: number) => `${askHigherLimit(max)}, or ask route_speed for one route's stretches.`,
  noSpeedRoute: (id: unknown) => `Atlas has no speed figures for route ${id} yet.`,
  noNetworkSpeed: (a: { name: string }) => `Atlas has no network speed figures for ${a.name} yet. Ask about one route (route_speed).`,
  speedWeekdays: 'Weekdays can differ by route; each route\'s own are in route_speed. For one route\'s every stretch, use route_speed.',
  // CIV-5866 (CIV-5849): the slowest list is cut at the limit, so its last figure is not the fastest stretch's; say
  // how many of the stretches with a figure are listed, beside the overall range, whatever the limit.
  speedSlowestShown: (shown: number, total: number) => shown < total
    ? `slowest ${shown} of ${total} stretches with a figure are listed in slowest, slowest first; the speeds in slowest alone do not span the route, so give the overall range (overallSpeedRange) with them, never the listed range as the route's range.`
    : `slowest ${shown} of ${total} stretches with a figure are listed in slowest, slowest first: every stretch with a figure is listed, slowest to fastest (see overallSpeedRange).`,

  // toolHelpers.ts
  // CIV-5925 (#1789): before 6 AM the previous day's late trips and the new day's first trips both run.
  newDay: (day: string, key: string) => `Before 6 AM "now" is still the previous day's service, but ${day}'s own first trips already run: ${key} gives this hour from ${day}'s schedule. Give both, each with its day.`,
  // Atlas-Internal#1825: two cities' "right now", one with no part of the day.
  /** CIV-7507 (Strategy, 2026-12-25): what today's date runs, said before any figure. `figures` is the day the figures given are for. */
  dateNoService: (who: string, vehicles: string, date: string) => `${who} has no ${vehicles} on ${dayOfDate(date)}.`,
  dateOtherDay: (who: string, date: string, day: DayType, own: DayType) => `On ${dayOfDate(date)}, ${who} runs its ${dayInSentence(day)} timetable, not its ordinary ${dayInSentence(own)} one.`,
  leftOutUnknown: (who: string, vehicles: string) => `Atlas can't tell what ${who} runs today, so its ${vehicles} aren't in this number.`,
  leftOutOtherDay: (who: string, vehicles: string, date: string, day: DayType, read: DayType) => `On ${dayOfDate(date)}, ${who} runs its ${dayInSentence(day)} timetable and this number is for a ${dayInSentence(read)}, so its ${vehicles} aren't in it.`,
  leftOutToo: (vehicles: string) => `Its ${vehicles} aren't in this number.`,
  onlyOneAgency: (who: string) => `These figures are ${who}'s alone, not the agencies' together. Name the agency left out, and why.`,
  dateDiffers: (who: string, date: string, own: DayType) => `${who}'s timetable for ${dayOfDate(date)} isn't its ordinary ${dayInSentence(own)} one.`,
  dateOrdinary: (date: string, own: DayType) => `${dayOfDate(date)} runs the ordinary ${dayInSentence(own)} timetable, by the dates in the agency's own file.`,
  dateUnknown: (who: string, s: { date: string; own: DayType; ended?: string; starts?: string; holiday?: true }) => `${s.holiday ? `${dayOfDate(s.date)} is a public holiday, but ${who}'s timetable lists its ordinary ${dayInSentence(s.own)} service` : s.ended ? `The timetable Atlas has for ${who} ended on ${longMonthDay(s.ended)}` : s.starts ? `The timetable Atlas has for ${who} starts on ${longMonthDay(s.starts)}` : `Atlas has not read which service ${who} runs on ${dayOfDate(s.date)}`}, so Atlas can't tell what runs today.`,
  dateRouteTrips: (date: string, day: DayType, trips: number, dayTrips: number) => `On ${dayOfDate(date)} this route's timetable has ${countOf(trips, 'trip')}, not the ${dayTrips} of its ordinary ${dayInSentence(day)}.`,
  dateRouteOtherTimes: (date: string) => `On ${dayOfDate(date)} this route has its usual number of trips, but at different times.`,
  dateRouteTimes: (date: string, day: DayType, at: { first: string; last: string }) => `On ${dayOfDate(date)} this route's timetable differs from its ordinary ${dayInSentence(day)}: its first trip that date leaves at ${at.first} and its last at ${at.last}.`,
  dateRouteUnknown: (date: string, day: DayType) => `Atlas can't tell which trips this route has on ${dayOfDate(date)}, because the agency's timetable for that date differs from its ordinary ${dayInSentence(day)}. These are the ordinary ${dayInSentence(day)}'s figures.`,
  dateTheseAre: (day: DayType) => `These are its ordinary ${dayInSentence(day)}'s figures.`,
  dateRoutesOut: (names: string, more: number) => `No trips that date: ${names}${more ? ` and ${more} more` : ''}.`,
  dateRoutesDiffer: (n: number, names: string | null) => `${countOf(n, 'other route')} ${n === 1 ? 'has' : 'have'} a different number of trips, or a different first or last trip, that date${names ? `: ${names}` : ''}.`,
  dateFiguresAre: (day: DayType) => `Say that first. The figures here are its ordinary ${dayInSentence(day)}'s: give them only as that, never as now's or today's.`,
  dateFiguresOther: (day: DayType) => `The figures here are the ${dayInSentence(day)} timetable's.`,
  nowSay: 'Give the local time, the day and the part of the day with its hours, for each agency asked about.',
  /** CIV-7155: routes_near, where no route listed shows service now and Atlas lacks the day's figures for some. */
  nowNoneShown: (n: { next: { label: string } }) => `Atlas shows no service at these stops in this part of the day now, and has no figures today for some of these routes: say which, and never say those don't run.${nextPart(n.next.label)}`,
  nowNoService: (n: { next: { label: string } }) => `No scheduled service in this part of the day now.${nextPart(n.next.label)}`,

  // tripTools.ts
  /**
   * CIV-4988 (#1543): a route's trips that leave outside Atlas's periods (before the AM peak starts or after Overnight
   * ends), named so an answer can reconcile trip_time's count with the stop and route figures, which read the periods only.
   */
  tripsOutsidePeriods: (times: readonly string[], from: string, to: string) =>
    `Includes ${times.length} ${times.length === 1 ? 'trip' : 'trips'} leaving outside Atlas's periods (${from} to ${to} the next morning), at ${joinList([...times])}; stop and route figures read the periods only, so they count ${times.length} fewer.`,
  tripLeaves: 'Where only a few trips run, the time each one leaves the stop asked about is listed. Give those times, not only how many there are.',
  /** CIV-7717: a time of 0 minutes is one minute written at both stops, mostly neighbours, but also at stops 2.7 km apart (CAMBUS), not a trip that takes no time. */
  tripSameMinute: 'A time of 0 minutes means the schedule gives both stops the same minute, so it doesn\'t say how long that trip takes: say that, and never say 0 minutes or work out a time.',
  tripTime: (TRIP_TIME_ONE_WAY: string) => `Scheduled minutes from leaving the first stop to arriving at the second; an hour with fewer than two trips has no figure and is left out of byHour, so a missing hour can still have a trip. ${TRIP_TIME_ONE_WAY}`,
  // CIV-5509 (#1711 E1, E2, E3): an empty trip_time, combined_frequency or service_amounts answer names the filter that emptied it.
  tripTimeNoRoute: (asked: readonly string[], serving: readonly string[], near: readonly string[]) => `No route ${joinList([...asked])} serves both stops; ${serving.length === 1 ? 'this one does' : 'these do'}: ${serving.join('; ')}.${near.length ? ` Atlas has no route named ${joinList([...asked])} here.${MCP_ANSWER_NOTES.closestNames(near)}` : ''}`,
  combinedNoTripsInWindow: (window: string, routes: readonly string[], nearest: { word: 'next' | 'last'; at: string }) => `No trips leave between these stops in ${window}; ${joinList([...routes])} ${routes.length === 1 ? 'goes' : 'go'} there at other times, and the ${nearest.word} one leaves at ${nearest.at}.`,
  serviceAmountsNoTrips: (route: string, day: string) => `Route ${route} is on the map on ${day} but has no trips in Atlas's timetable, so Atlas has no amounts for it.`,
  // CIV-7335 (#2307): CTA's X9 read "every 12 min" for 6 PM to midnight, with its last bus at 8:14 PM.
  combinedDepartures: `Departures from the first stop on trips that go on to the second. Each wait comes with the first and last trip in those hours. A wait that says from or until holds only from or until that time: give the time with it, and never say it lasts to the end of the hours asked about. Where a next trip or a trip before is given, buses or trains also run outside those times, but not at that wait: say when that trip is, and never say service stops or starts there. Where a wait names no such time but its last trip is well before the end of those hours, or its first is well after the start, say when that trip is, as the last or first in those hours: others can run outside them. Where one route stops earlier than another, say so; where several share the same time, say it once. ${LONGEST_WAIT}`,
  longestWait: LONGEST_WAIT,
  /** CIV-7296 (Strategy, 2026-12-25): in place of a longest wait that may be the hours with no service at night. */
  nightBreak: (from: string, to: string) => `No trips between ${from} and ${to}. That may be the night break, so Atlas gives no longest wait: say there are no trips between those times, and don't call it the usual wait.`,

  // list_agencies and find_route (#1192): an on-demand-only service, with zones but no fixed routes
  // Atlas-Internal#1836 (round b3 OD2, OD4): asked who can ride or whether a child may ride alone, answers looked for a rule
  // the tool dropped on purpose (CIV-5097: who may ride is how-to-ride information, CIV-1784) or gave one from memory.
  onDemandNoRiderRules: 'Atlas has no rules on who may ride (ages, riding alone, eligibility): they are how-to-ride information, which Atlas leaves out. Asked, say Atlas has none, and give none from your own knowledge, a web search or the agency\'s pages.',
  onDemandOnlyFound: 'is an on-demand service Atlas has, with no fixed routes or schedule.',
  onDemandOnly: 'These are on-demand services Atlas has (rides by request in a zone), with no fixed routes or schedule: Atlas has their zones, hours and trip rules through on_demand_zones, and no route figures.',

  // transfer_waits (CIV-4433: new wording, pending Ryan's OK)
  transferReading: (from: string, to: string) => `Scheduled waits at this stop: for each ${from} trip arriving here, the minutes until the next ${to} trip leaves, grouped by the part of the day the ${from} trip arrives in. typicalWait is the middle wait; noLaterDeparture counts arrivals with no ${to} trip later that day. From the published schedule only: no walking time between stops of this name is added, and Atlas doesn't know whether a connection is held. For the other direction, call again with the routes swapped.`,
  transferStopChoices: 'No stop has exactly this name. These are the closest: ask which one is meant, or call again with one of them.',
  transferStopIdNotFound: 'No stop has this ID. Call again with the stop name.',
  transferRouteNotFound: "Atlas has no route of this name at this agency. Call find_route with the name as asked. Where it is another agency's route (a change from the TTC subway to MiWay at Kipling), call transfer_waits again with that agency as to_agency (CIV-5420).",
  transferSameRoute: 'Both names are the same route. Ask for two different routes.',
  // #1617 (CIV-5425): the route often stops at the same corner under another name; nearestStops says where.
  transferRouteNotHere: 'The routes in routeNotHere don\'t stop at a stop of this name; routesHere are the ones that do. nearestStops gives, for each, its closest stops and how far they are from this one: one a few metres away is the same corner under another name, so say the route stops there and call transfer_waits again with that stop\'s name if both routes serve it. Never say the route doesn\'t serve the corner.',
  // CIV-5508 (D10, D11): what the arrivals and departures leave out, and a part of the day with none said as such.
  transferLeftOut: (from: string, to: string) => `Left out: a ${from} trip that starts at this stop doesn't arrive here, and a ${to} trip that ends here or only passes without boarding doesn't leave from it; a trip that calls here twice counts once. noArrivalsIn names the parts of the day with no ${from} arrival ("none" when every part has one): never say a part of the day with no row has a wait.`,
  transferOwnStops: "Each route is read at the stops it serves here (fromStops, toStops): one station's street stops and platforms, or the other agency's stops at the place. Atlas counts no walking time between them, so say the wait is from the schedule only.",
  transferOtherTimeZone: (a: string, b: string) => `The two agencies keep different time zones (${a}, ${b}), so Atlas gives no wait between their schedules.`,
  transferNoTimetable: 'Atlas has no trip times for this stop yet; say so rather than estimating.',
  transferNoWaits: 'Atlas gives no wait when it has no trip here for one of the routes on this day. Say so, never that the route doesn\'t run; don\'t estimate one.',
  transferByDirection: (more: boolean) => `One row per transfer: the first route arriving in one direction, the second leaving in one direction${more ? ' (the pairs with the most arrivals; others are left out)' : ''}. Give the row for the directions asked about, or each row; never merge the rows into one wait.`,
  transferStopsTogether: (n: number) => `${n} stops share this name (often each side of the street or each platform); arrivals and departures at all of them are read together. Call again with stop_id for one of them alone.`,

  // route_standards (CIV-4787: new wording, pending Ryan's OK)
  routeStandardsMiss: (period: string, every: number, wait: string | null, shown: string, leftOut: boolean, keptAt: number | null = null, schedule: string | null = null) =>
    wait == null && partwayMiss(shown, every) != null ? `${period}: ${partwayMiss(shown, every)}`
    : wait == null ? `${period}: no regular frequency (${shown}), so it does not meet ${headwayEvery(every)}`
    // Atlas-Internal#2158: each direction's own schedule, which holds the long wait or early end; the list's words can hide it (Hamilton 51, evening).
    : leftOut && schedule ? `${period}: ${wait} typical wait is within ${headwayEvery(every)}, but the map's filter leaves it out. Its schedule then is: ${schedule}. The filter counts the waits in every direction, with the one before the first trip and after the last${keptAt != null ? `, and keeps the route only at ${headwayOrBetter(keptAt)}` : ''}. This period fails by the map's rule, not by its typical wait`
    : leftOut ? `${period}: ${wait} typical wait is within ${headwayEvery(every)}, but the map's filter leaves it out because some waits in the period run longer (${shown})${keptAt != null ? `; the filter keeps it only at ${headwayOrBetter(keptAt)}` : ''}. This period fails by the map's rule, not by its typical wait`
    : `${period}: ${wait} (${shown}), not ${headwayOrBetter(every)}`,
  routeStandardsPeriods: (every: number, periods: string, span: string, edgesRead = false) => `Tested against ${headwayOrBetter(every)} in these Atlas periods, which stand for ${span}: ${periods}. A route passes only if every one of them passes, by the same figure the map grades (the typical wait on the route's slower direction, with the wait to the period's edge counted where service starts or stops partway), as routes_at_frequency reads it. A period whose typical wait passes can still fail when its service runs less often for part of it (shown "until" a time): the map's filter leaves it out, and its why says so. ${edgesRead
    // CIV-4813 (#1512): the one place the two differ on purpose, said where it applies; the routes running are counted alike.
    ? `On top of that, each route's first and last waits count here (for a frequency the map doesn't grade, or at the span's own edges), so a route listed as "Last wait" or "First wait" fails here though routes_at_frequency lists it as meeting. The routes running are counted the same way in both.`
    : 'Each period passes or fails exactly as routes_at_frequency reads it, and the routes running are counted the same way.'}`,
  routeStandardsSpanEdge: (edge: string) => `Atlas grades whole parts of the day, so ${edge} overlap the span only in part. The hours of each inside the span are graded against the same standard (CIV-5419), each direction alone at the stop the map grades it at, by the band test the map's grades use; a direction with fewer than two trips in those hours isn't graded. Their first and last waits are checked too: a route fails when the wait from the span's opening to its first trip, or from its last trip to the span's close, breaks the standard. Each route's first and last trip are given too; startsAfterSpanOpens and endsBeforeSpanCloses name the routes whose first or last trip falls inside the span, for information.`,
  routeStandardsPartUnread: (count: number) => `The covered hours of the partly covered periods couldn't be read for ${count === 1 ? '1 route' : `${count} routes`} (named in partlyCoveredNotGraded): Atlas has no stop it can read each direction at there, so only their first and last waits in those hours were checked. Don't call their pass a pass for those hours.`,
  routeStandardsEdgeWaitsUnchecked: (count: number) => `First and last waits couldn't be checked for ${count === 1 ? '1 route' : `${count} routes`}: Atlas has no published timetable for them here, so only their period figures were tested.`,
  /** CIV-4813: a first or last wait that breaks the standard, with the trip and the edge it is measured to. #1596: the trip is
   *  named as the last to start before the edge (or first after it), from both directions, so a later last trip (HSR 11's
   *  1:10 AM beside an 11:20 PM before midnight) doesn't read as a second last trip. */
  routeStandardsEdgeMiss: (m: { side: 'open' | 'close'; wait: number; trip: number | null; window: { start: number; end: number } }, every: number, of: string) => m.side === 'close'
    ? `Last wait: ${m.wait} min from the last trip to start before ${clockTime(m.window.end)} (${clockTime(m.trip ?? m.window.start)}, either direction) to ${clockTime(m.window.end)}, the end of ${of}, which breaks ${headwayOrBetter(every)} under Atlas's first- and last-wait rule`
    : `First wait: ${m.wait} min from ${clockTime(m.window.start)}, the start of ${of}, to the first trip to start after it (${clockTime(m.trip ?? m.window.end)}, either direction), which breaks ${headwayOrBetter(every)} under Atlas's first- and last-wait rule`,
  /** CIV-7471: one direction's first or last wait over the whole route; `shorter` is the first (or last) trip in the gap that is cut short, which can still have more stops than the branch `branch` says it is measured from; `more`, whether another trip over the whole route runs outside the hours on that side. */
  standardDirectionMiss: (way: string | null, side: 'open' | 'close', wait: number, vehicle: string, stop: string, at: number, span: { start: number; end: number }, shorter: number | null, more = false, branch = false) => (side === 'open'
    ? `First wait${wayInLine(way)}: ${wait} min from ${clockTime(span.start)} to the first ${vehicle} over the whole route${branch ? ' or a whole branch' : ''}${more ? ` after ${clockTime(span.start)}` : ''}, which leaves ${stop} at ${clockTime(at)}.`
    : `Last wait${wayInLine(way)}: ${wait} min from the last ${vehicle} over the whole route${branch ? ' or a whole branch' : ''}${more ? ` before ${clockTime(span.end)}` : ''}, which leaves ${stop} at ${clockTime(at)}, to ${clockTime(span.end)}.`)
    + (shorter == null ? '' : side === 'open' ? ` Trips over only part of the route leave in between, the first at ${clockTime(shorter)}.` : ` Trips over only part of the route leave in between, the last at ${clockTime(shorter)}.`),
  standardNoWholeTrip: (way: string | null, span: { start: number; end: number }) => `${way ? `${way}: no` : 'No'} trip runs the whole route that way from ${clockTime(span.start)} to ${clockTime(span.end)}; shorter ones do.`,
  /** CIV-7471: the far end that misses where the whole route's own waits pass; `others`: how the trips in the gap are shorter. */
  standardMainPart: (way: string | null, side: 'open' | 'close', [from, to]: readonly [string, string], at: number, others: 'start' | 'end' | 'both' | null) =>
    `${way ? `${way}: the` : 'The'} ${side === 'open' ? 'first' : 'last'} trip from ${from}${others === 'start' ? '' : ` to ${to}`} leaves at ${clockTime(at)}${others == null ? '' : `; ${side === 'open' ? 'earlier' : 'later'} trips don't ${others === 'start' ? 'start there' : 'go that far'}`}.`,
  /** CIV-7471 (Strategy, 2026-12-27): the same where a trip that goes that far runs outside the hours asked about, so "last" isn't said of the day (LA Metro 108, 6:07 then 7:01 PM). */
  standardMainPartInHours: (way: string | null, side: 'open' | 'close', [from, to]: readonly [string, string], at: number, beyond: number, span: { start: number; end: number }) =>
    `${way ? `${way}: the` : 'The'} trip from ${from} to ${to} at ${clockTime(at)} is the ${side === 'close' ? `last before ${clockTime(span.end)}; the next that goes that far leaves at ${clockTime(beyond)}` : `first after ${clockTime(span.start)}; the one before it left at ${clockTime(beyond)}`}.`,
  standardNoLongerTrip: (way: string | null, [from, to]: readonly [string, string], span: { start: number; end: number }) => `${way ? `${way}: no` : 'No'} trip runs all the way from ${from} to ${to} from ${clockTime(span.start)} to ${clockTime(span.end)}; shorter ones do.`,
  standardEachWay: (mainPart: number) => `First and last waits in the span are read each way on its own, on trips over the whole route, as they leave their first stop; a few rare longer trips don't decide what the whole route is.${mainPart ? ' A route that passes on its main part only misses at a far end some of its trips go on to: never count it as passing, and name that end.' : ''}`,
  standardWaitsPooled: (count: number) => `For ${count === 1 ? '1 route' : `${count} routes`}, first and last waits were read with both directions together, because the timetable here doesn't say which way each trip goes. One way can start later or end earlier than that shows.`,
  routeStandardsPartPeriods: (periods: readonly string[]) => `${joinList(periods)} ${periods.length > 1 ? 'are' : 'is'} only partly inside the span: the hours inside it are graded against the same standard, and the wait to the span's edge is checked.`,
  /** CIV-5419: a direction that breaks the standard in the covered hours of a part of the day the span only partly covers. */
  routeStandardsPartMiss: (m: { window: { start: number; end: number }; direction: string; typical: number; longest: number; trips: number }, every: number, period: string) =>
    `${period}, the part inside the span (${clockTime(m.window.start)} to ${clockTime(m.window.end)}), ${m.direction}: ${headwayEvery(m.typical)} typical, longest wait ${m.longest} min over ${m.trips} trips, not ${headwayOrBetter(every)} in those hours alone (routes_at_frequency reads the whole part of the day)`,
  routeStandardsWhole: 'No Atlas period lies wholly inside the span, so the periods it overlaps are tested whole.',
  routeStandardsPeriodsOnly: 'The span is the hours of the periods asked for. Each period counts its first and last waits under Atlas\'s rule (a service edge gets one allowance), as in routes_at_frequency. A route whose first trip is after the span opens or whose last is before it closes is named under startsAfterSpanOpens or endsBeforeSpanCloses, for information.',
  routeStandardsTotals: (tested: number, pass: number, fail: number, notRunning: number, onDay: number, closest: readonly { meets: number; routes: readonly string[] }[] = [], periods = 0, mainPart = 0) => `${pass} pass${mainPart ? `, ${mainPart} pass on their main part only (not a pass)` : ''} and ${fail} fail, ${tested} routes running in these periods; ${notRunning} of the ${onDay} routes on this day ${notRunning === 1 ? 'has' : 'have'} no trip in them; they and any routes with only some trips (someTripsOnlyRoutes) are not counted. ${mainPart ? 'The three together are' : 'Pass plus fail is'} the routes running. Always say how many routes were tested.${closest.length ? ` Of the failing routes, ${closest.map(c => `${c.routes.length > 12 ? `${c.routes.length} routes` : joinList(c.routes)} ${c.routes.length === 1 ? 'meets' : 'meet'} it in ${c.meets} of the ${periods} parts of the day tested`).join('; ')}. Say so, and never say none came close.` : ''}`,
  /** #1512: the routes with some trips but no frequency figure in the span, left out of "running" as routes_at_frequency leaves them out. */
  routeStandardsSomeTripsOnly: (count: number) => { const one = count === 1; return `${count} ${one ? 'route has' : 'routes have'} some trips in these periods but too few for a frequency figure, so Atlas does not count ${one ? 'it' : 'them'} as running, as routes_at_frequency and the map do not. ${one ? 'It is' : 'They are'} named in someTripsOnlyRoutes; do not call ${one ? 'it' : 'them'} passing or failing.`; },
  /** #1511: the compact answer's shape: failing routes with figures a page at a time, passing routes by name. */
  routeStandardsCompact: (shown: string, failing: number, passing: number) => `Totals first. failing names every failing route (${failing}), so the whole list of misses is already here; only their figures come a page at a time (${shown}). Asked which routes miss, list every name in failing, not only the ones with figures. Each failing route's row gives figures, each tested period's figure in periodsTested's order, and its first and last trips. Passing routes (${passing}) are named in passing; for a table of every route, call again with list "passing" for their rows the same way. Every route is counted in the totals.`,
  // Atlas-Internal#1749 (CIV-5939): asked for every route's figures against a standard, answers had only the failing routes'.
  routeStandardsCompactPassing: (shown: string, passing: number, failing: number) => `Totals first. This page is the passing routes' rows (${shown} of the ${passing} passing), each with figures, each tested period's figure in periodsTested's order, and its first and last trips. failing names every failing route (${failing}); their rows come without list "passing". Every route is counted in the totals.`,
  routeStandardsMorePassing: (offset: number, next: number) => `Every passing route is already named in passing. Call again with list "passing" and offset ${offset} for the rows of the next ${next}.`,
  routeStandardsMore: (offset: number, next: number) => `Every failing route is already named in failing. Call again with offset ${offset} only for the figures of the next ${next}.`,
  // CIV-4902 (round 5 AG7, AG6): the rows are every route that day; the answer kept a brand's routes without saying how, and miscounted its own rows.
  routeStandardsChosen: 'These routes are every route the agency runs that day. When the question names some of them (a brand, a street, a list), say which routes you kept and how you picked them, by their names here.',
  ownCountRows: 'A count of rows here, or a row\'s place among them, is yours unless a field gives it: count each row before you say it, and say "by my count".',
  routeStandardsNeedSpan: 'Give periods (such as ["Midday", "Evening"]) or from_time and to_time (such as "06:00" and "24:00"), and every as minutes.',
} as const;
