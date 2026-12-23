/**
 * CIV-6859: the fixes from MCP test round 1 (CIV-6853), one test per Atlas-Internal issue: each missed point is now in the
 * answer the assistant reads, not left for it to notice.
 */
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { edgeWait } from './atlasData/figures';
import type { RouteSummary } from '../shared/mcpStore';
import { meetingFromRoutes } from './atlasData/routes';
import { coverageHandlers } from './coverageTools';
import { DOCS_METHOD_TEXT } from './docsMethods.generated';
import { lateMovedMost } from './liveTools';
import { stopOwnTrips } from './stopOwnTrips';
import { INSTRUCTIONS, TOOL_RULES, TOOLS } from './toolDefs';
import { atNamedPlace, named } from './tripData';
import { COVERAGE_METROS_RULE_TEXT } from '../shared/frequentCoverageMetrosRule';
import { periodWithHours } from '../shared/config';
import type { McpStop } from '../shared/mcpStore';

const week = (share: number, departures = 600) => ({ late: { share, departures } });

describe('MCP test round 1 (CIV-6859)', () => {
  it('#2062: a route that shares vehicles with none is said to form its group alone', () => {
    expect(MCP_ANSWER_NOTES.busesGroupFormedBy(['504'], 'streetcars')).toBe('The 504 forms this group alone: no other route shares its streetcars. Say so with the figure.');
    expect(MCP_ANSWER_NOTES.busesGroupFormedBy(['1', '2'], 'buses')).toMatch(/^1 and 2 share buses/);
  });
  it('#2063: the part of the day whose late share moved most is named (TTC 505, PM peak 34.6% to 21.6%)', () => {
    const bands = { all: { thisWeek: week(0.1), lastWeek: week(0.9) }, pmPeak: { thisWeek: week(0.216), lastWeek: week(0.346) }, evening: { thisWeek: week(0.191), lastWeek: week(0.136) } };
    expect(lateMovedMost(bands)).toEqual([{ partOfDay: periodWithHours('pmPeak'), lastWeek: 0.346, thisWeek: 0.216 }]);
    // A week with too few departures to state a figure from is never the one that moved most, and one part alone is no comparison.
    expect(lateMovedMost({ ...bands, overnight: { thisWeek: week(0.9, 5), lastWeek: week(0) } })).toHaveLength(1);
    expect(lateMovedMost({ pmPeak: bands.pmPeak })).toEqual([]);
    expect(lateMovedMost({ ...bands, midday: { thisWeek: week(0.33), lastWeek: week(0.2) } }).map(r => r.partOfDay)).toEqual([periodWithHours('pmPeak'), periodWithHours('midday')]);
  });
  it('#2064: with no History, nothing about the past comes from memory, even labelled', () => {
    expect(MCP_ANSWER_NOTES.noHistoryAgency('OC Transpo')).toMatch(/from your own knowledge, even labelled as yours: no dates/);
    expect(INSTRUCTIONS).toMatch(/no past schedule for a route or a year, or can't serve an agency at all, say so and give no date, event or figure for it from memory, even labelled/);
  });
  it('#2065: a Late answer carries what runs from 2 to 6 AM (MBTA Saturday: none every 30, 81 with some trips)', () => {
    expect(MCP_ANSWER_NOTES.overnightToo(30, 0, 81)).toBe(`This part of the day ends when ${periodWithHours('overnight')} starts. There, no route runs every 30 min or better, and 81 run some trips with no regular frequency. Asked about service at night, give this too.`);
  });
  it('#2066: no night route at 60 also says none at the loosest grade, and that this is Atlas\'s night rule', () => {
    const note = MCP_ANSWER_NOTES.noNightRoute({ name: 'BC Ferries' }, 60, 'Weekday', 90);
    expect(note).toMatch(/none runs every 90 min or better then either/);
    expect(note).toMatch(/Atlas's night rule, not a claim that nothing runs late/);
    expect(MCP_ANSWER_NOTES.noNightRoute({ name: 'BC Ferries' }, 60, 'Weekday', null)).not.toMatch(/either/);
  });
  it('#2067: a question about two figures that differ is explain_method\'s, every view included', () => {
    expect(TOOLS.find(t => t.name === 'explain_method')!.description).toMatch(/^Use this when someone asks why two Atlas figures differ.*single stop's included/);
  });
  it('#2068: a city with no coverage figure hears which metros the table holds', async () => {
    const out = await coverageHandlers.frequent_coverage({ city: 'Kingston' }) as { note: string };
    expect(out.note).toContain(COVERAGE_METROS_RULE_TEXT);
  });
  it('#2069: who may ride is never given, from a web search either', () => {
    for (const text of [TOOL_RULES, INSTRUCTIONS]) expect(text).toMatch(/who may ride \(ages, riding alone\), even from your own knowledge or a web search/);
    expect(MCP_ANSWER_NOTES.onDemandNoRiderRules).toMatch(/a web search/);
  });
  it('#2070, #1811: asking which agency still says what Atlas can\'t do for any of them', () => {
    expect(MCP_ANSWER_NOTES.routeNumberAsk).toMatch(/a late cut-off goes to 30 minutes at most/);
    expect(MCP_ANSWER_NOTES.routeNumberAsk).toMatch(/can't tell which vehicle is the person's own/);
    expect(MCP_ANSWER_NOTES.vehiclesEach).toMatch(/list every vehicle.*last stop passed, how many minutes ago, and its next stop/);
  });
  it('#2071: the Docs say lists show the route card\'s numbers (CIV-1447)', () => {
    expect(DOCS_METHOD_TEXT.figures).toMatch(/Route lists, agency pages, Compare and search show the route card’s numbers/);
    expect(DOCS_METHOD_TEXT.figures).not.toMatch(/show the filter’s value/);
  });
  it('#2072: stops along a street of the name don\'t stand for the station another agency names exactly', () => {
    const stop = (name: string, lat: number, lon: number): McpStop => ({ id: name, name, lat, lon, routeIds: [] });
    const station = stop('Westlake', 47.6115, -122.3372);
    const street = [stop('Westlake Ave N & Galer St', 47.6325, -122.3405), stop('Westlake Ave & 7th Ave', 47.6135, -122.3378)];
    const matched = named(street, 'Westlake');
    expect(matched).toHaveLength(2);
    expect(atNamedPlace(matched, [station]).map(s => s.name)).toEqual(['Westlake Ave & 7th Ave']);
    expect(atNamedPlace(matched, [])).toEqual(matched);
  });
  it('#2074: a route "removed" from one date\'s count that runs that day today is not called removed (YRT 360)', () => {
    expect(MCP_ANSWER_NOTES.changesRouteNoneCounted('Weekday')).toMatch(/not a removed route/);
    expect(MCP_ANSWER_NOTES.changesRemovedSameDay('Weekday')).toMatch(/never that it was removed, cut or ended/);
  });
  it('#2075: the delivered counts say they leave out trips too short to judge', () => {
    expect(MCP_ANSWER_NOTES.deliveredByHourDirection).toMatch(/10 stops or fewer, or under 12 minutes.*not every scheduled trip/);
  });
  it('#2077: a range\'s own slower end is no edge (TTC 17), and a part-period frequency is not "no regular frequency" (989)', () => {
    expect(edgeWait('every 16–22 min until 11 PM', 22)).toBe(false);
    expect(edgeWait('every 16–22 min until 9 PM', 60)).toBe(true);
    const route = (name: string, shown: string) => ({ name, longName: null, mode: 'Bus', figures: { evening: { waitMinutes: null, shown } } }) as unknown as RouteSummary;
    const list = [route('989', 'every 16 min until 7:38 PM'), route('996', 'some trips (4), but no regular frequency')];
    const at20 = meetingFromRoutes(list, 'evening', 20);
    expect(at20.partOfPeriod.map(r => r.route)).toEqual(['989']);
    expect(at20.someTripsOnly.map(r => r.route)).toEqual(['996']);
    // At a bar it doesn't meet it stays named with its schedule, never dropped.
    expect(meetingFromRoutes(list, 'evening', 10).someTripsOnly.map(r => r.route)).toContain('989');
  });
  it('#2078: a route with no short name counts the trips that leave the stop (Bainbridge Island, 4:45 and 5:20 AM)', () => {
    const overnight = periodWithHours('overnight');
    const card = { routes: [{ route: '37', destinations: [], allDestinations: { [overnight]: '1 trip from 2–3 AM and 5–6 AM' } }] };
    const names = new Map([['37', 'Bainbridge Island ↔ Seattle']]);
    const out = stopOwnTrips(card, [{ route: '37', period: 'overnight' }], [{ byRoute: new Map([['Bainbridge Island ↔ Seattle', [285, 320]]]) }], names, true);
    expect(out.routes[0].allDestinations![overnight]).toMatch(/^2 trips from 4/);
  });
});
