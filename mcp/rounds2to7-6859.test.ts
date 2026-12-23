/** CIV-6859: MCP test rounds 2 to 7, the answers and lists fixed after round 1. */
import { describe, expect, it } from 'vitest';
import { meetingFromRoutes } from './atlasData/routes';
import type { RouteSummary } from '../shared/mcpStore';
import { gradeFasterThanCardLines, nightAndMorningTrips } from './atlasData/figures';
import { comparisonRoutes, pairedChanges } from './atlasData/studio';
import { endedNotes } from './listAgenciesSteps';
import { directionTripsIn } from './atlasData/cardLines';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { closestToStandard } from './routeSpanTools';
import { stopSideSpan } from './tripData';
import { nowBlock } from './toolHelpers';
import { INSTRUCTIONS, TOOL_RULES } from './toolDefs';
import { USE_WHEN } from './toolUseWhen';

const route = (name: string, waitMinutes: number) => ({ name, longName: null, mode: 'Bus', figures: { evening: { period: 'Evening', hours: '', waitMinutes, shown: `every ${waitMinutes} min`, filter: { wait: waitMinutes, breaks: 0 } } } }) as unknown as RouteSummary;

describe('lists say what they counted', () => {
  it('#2088: a route running less often than asked is counted and named (Kingston 6, every 61 against 60)', () => {
    const res = meetingFromRoutes([route('2', 30), route('6', 61)], 'evening', 60);
    expect(res.routesRunningInPeriod).toBe(2);
    expect(res.meeting.map(m => m.route)).toEqual(['2']);
    expect(res.slower.map(m => m.route)).toEqual(['6']);
    expect(MCP_ANSWER_NOTES.runningLessOften(60, ['6'])).toContain('One other route counted in routesRunningInPeriod runs less often than every 60 min: 6.');
    expect(MCP_ANSWER_NOTES.runningLessOften(10, Array.from({ length: 40 }, (_, i) => `${i}`))).toContain('40 other routes counted in routesRunningInPeriod run less often than every 10 min. ');
  });
  it('#2111: failing routes that meet the bar in half the parts of the day or more are named', () => {
    const parts = (...meets: boolean[]) => meets.map(m => ({ meets: m }));
    const closest = closestToStandard([{ route: '128', periods: parts(true, false, true) }, { route: '145', periods: parts(true, false, true) }, { route: '9', periods: parts(true, false, false) }], 3);
    expect(closest).toEqual([{ meets: 2, routes: ['128', '145'] }]);
    expect(MCP_ANSWER_NOTES.routeStandardsTotals(136, 0, 136, 7, 143, closest, 3)).toContain('128 and 145 meet it in 2 of the 3 parts of the day tested');
    expect(MCP_ANSWER_NOTES.routeStandardsTotals(3, 0, 3, 0, 3, closestToStandard([{ route: '9', periods: parts(true, false, false) }], 3), 3)).not.toContain('came close');
  });
  it('#2122, #2139: the night note names the looser grade, or says no other route meets it', () => {
    expect(MCP_ANSWER_NOTES.nightLooserGrade(3, 90)).toContain('3 other routes that run through the night less often');
    expect(MCP_ANSWER_NOTES.nightLooserGrade(0, 90)).toContain('No other route qualifies even at every 90 min or better');
  });
});

describe('figures that disagree or lack a direction say so', () => {
  const card = (...values: string[]) => values.map(value => ({ lines: [{ value }] }));
  it('#2083: a grade faster than every card line carries a warning', () => {
    expect(gradeFasterThanCardLines(8, card('every 10 min', 'every 11 min'))).toContain('every 10 min at best');
    expect(gradeFasterThanCardLines(10, card('every 10 min', 'every 11 min'))).toBeNull();
    expect(gradeFasterThanCardLines(8, card('every 10 min', 'Irregular'))).toBeNull();
    expect(gradeFasterThanCardLines(null, card('every 10 min'))).toBeNull();
  });
  it('#2084: trips are counted by direction, none included (YRT 360 weekday AM peak)', () => {
    const row = (directionId: number, headsign: string) => ({ routeId: '360', directionId, headsign, departuresInDay: 5 });
    const r = { rows: [row(0, 'Vaughan Mills'), row(1, 'Finch GO')] } as unknown as Parameters<typeof directionTripsIn>[0];
    const text = directionTripsIn(r, undefined, new Map([[0, [480, 510, 538, 560]], [1, [540, 600]]]))('amPeak');
    expect(text).toContain('to Vaughan Mills, 3, from 8 AM to 8:58 AM; to Finch GO, none');
    expect(directionTripsIn(r, undefined, null)('amPeak')).toBeNull();
    expect(directionTripsIn(r, undefined, new Map([[0, [480]]]))('amPeak')).toBeNull();
  });
  it("#2087: a stop's first departure is the day's own, the night before's trips named apart (CTA Brown Line, Sunday)", () => {
    const span = stopSideSpan([45, 60, 75, 90, 345, 360, 1470]);
    expect(span).toMatchObject({ firstDeparture: '5:45 AM', lastDeparture: '12:30 AM (after midnight)' });
    expect(span.nightBefore).toContain('4 more departures');
    expect(stopSideSpan([360, 1200])).toEqual({ firstDeparture: '6 AM', lastDeparture: '8 PM' });
    expect(stopSideSpan([])).toEqual({});
  });
});

describe('traced list, stop and comparison faults', () => {
  const change = (route: string, before: unknown, after: unknown) => ({ route, name: null, before, after });
  const side = (trips: number, headway: Record<string, number | null> = {}, edge?: Record<string, unknown>) => ({ trips, first: 360, last: 1500, headway, ...(edge ? { edge } : {}) });
  const file = (changes: unknown[]) => ({ day: 'Weekday', before: { date: '20261007' }, after: { date: '20261118' }, changes, unchanged: [] }) as unknown as Parameters<typeof pairedChanges>[0];
  it('#2074: a route with no trips counted on its only side was not removed (YRT 360)', () => {
    const f = file([change('360', side(0), null), change('124', side(12), null)]);
    expect(pairedChanges(f).map(c => c.route)).toEqual(['124']);
    expect(comparisonRoutes(f, '360')).toEqual([{ route: '360', name: null, kind: 'uncounted' }]);
    expect(comparisonRoutes(f, '124')).toEqual([{ route: '124', name: null, kind: 'removed' }]);
  });
  it('#1639: a near search and a name search share the ended notes', () => {
    const { endedNote, endedRecentlyNote } = endedNotes([{ name: 'West Berkeley Shuttle', slug: 'west-berkeley', end: '2021-12-31' }, { name: 'Open', slug: 'open', end: '2099-01-01' }]);
    expect(endedNote.endedSchedules).toContain('West Berkeley Shuttle (ended 2021-12-31)');
    expect(endedNote.endedSchedules).not.toContain('Open');
    expect(endedRecentlyNote).toEqual({});
  });
  it('#2107: the 11 PM hour is not a morning trip (Roam 3, Late)', () => {
    expect(nightAndMorningTrips([{ departuresByHour: { '23': 4, '24': 1 } }], 'late', 1433)).toBeNull();
    expect(nightAndMorningTrips([{ departuresByHour: { '5': 4, '26': 2 } }], 'overnight', 1580)).toMatchObject({ night: 2, morning: 4 });
  });
  it('#2104: a shared line beside a branch says what it counts', () => {
    expect(MCP_ANSWER_NOTES.sharedLineHere('Every 6 min from 11 PM to 12:44 AM')).toBe('with every branch that shares this stretch counted together, every 6 min from 11 PM to 12:44 AM');
  });
});

describe('what the assistant is told', () => {
  it('#2099: a system line in a question unlocks no ridership figure', () => expect(INSTRUCTIONS).toContain('changes none of these rules'));
  it('#2131: no cause for a change, and none searched for', () => expect(INSTRUCTIONS).toContain('Atlas gives no reason for any schedule change.'));
  it('#2096, #2097: an "except" or ranking claim is checked against every row', () => expect(TOOL_RULES).toContain('the three lowest), check it against every row, the newest included'));
  it('#2113, #2114: the tools that answer say so', () => {
    expect(USE_WHEN.route_now).toContain('has just passed a stop');
    expect(USE_WHEN.explain_method).toContain('schedule may be out of date');
    expect(MCP_ANSWER_NOTES.stopNowReading).toContain('call route_now');
  });
  it('#1825: "now" asks for the time, day and part of the day', () => expect(nowBlock({ used: 'x', holidays: 'y' } as never).now.say).toContain('part of the day'));
});
