/** The MCP's answer notes for route_standards. Part of MCP_ANSWER_NOTES (answerNotes.ts), which every tool reads. */
import { headwayEvery, headwayOrBetter } from '../shared/headwayText';
import { clockTime } from '../shared/timeText';
import { joinList } from '../shared/overflowText';
import { periodWithHours } from '../shared/config';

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

/** CIV-7471: a direction's card name inside a sentence: ", eastbound", ", to Union"; nothing where it has none. */
const wayInLine = (way: string | null): string => (way ? `, ${/^\w+bound$/.test(way) ? way.toLowerCase() : way}` : '');

export const STANDARDS_NOTES = {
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
  // CIV-5488: a span with no period in it (1-5 AM).
  routeStandardsEarlySpan: (span: string) => `Atlas can't test ${span} on its own. For the night, ask by part of the day instead: ${periodWithHours('late')} or ${periodWithHours('overnight')}. Each is tested whole, so say which hours the answer covers.`,
} as const;
