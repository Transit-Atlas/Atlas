/**
 * CIV-5353 b3 group 5 (missing hours or caveat): the answer dropped what the tool held or Atlas never said.
 * #1837: a zone with a last day says to give that date with its hours. #1832: night_service says when a route is the only
 * one that meets the rule. #1821: the server instructions say Atlas has no alerts or cancellations.
 */
import { describe, expect, it, vi } from 'vitest';
import { NIGHT_GRADE_WIDEST } from '../shared/nightService';

const agency = { slug: 'metro-transit', name: 'Metro Transit' };
const fig = (shown: string, waitMinutes: number | null) => ({ hours: '', shown, waitMinutes });
const route = (name: string, night: number | null, overnight: ReturnType<typeof fig>) => ({
  key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], night: night ?? undefined,
  figures: { late: fig('every 30 min', 30), overnight },
});
let list = [route('AIRPRT', 27, fig('every 27 min', 27)), route('5', null, fig('some trips (2), but no regular frequency', null)), route('9', null, fig('no service', null))];

vi.mock('./toolHelpers', async orig => ({ ...(await orig<typeof import('./toolHelpers')>()), needAgency: async () => agency, validThrough: () => '2027-01-22' }));
vi.mock('./atlasData', async orig => ({ ...(await orig<typeof import('./atlasData')>()), routeList: async () => list }));
// night_service also reads the timetable for trips the rows don't count (Atlas-Internal#2073); these fixtures have none.
vi.mock('./tripData', async orig => ({ ...(await orig<typeof import('./tripData')>()), routeTripStarts: async () => null }));

const { nightHandlers } = await import('./nightTools');
const { MCP_ANSWER_NOTES } = await import('./answerNotes');
const { INSTRUCTIONS } = await import('./toolDefs');
const ask = (every: number) => nightHandlers.night_service({ agency: 'Metro Transit', every }) as Promise<Record<string, any>>;

describe('missing hours or caveat (CIV-5353 b3 group 5)', () => {
  it('#1832: one route of many meeting the night rule is called the only one', async () => {
    const r = await ask(60);
    expect(r.routesRunningThroughNight).toBe(1);
    expect(r.note).toBe(MCP_ANSWER_NOTES.onlyNightRoutes(1, 3));
    expect(r.note).toMatch(/^Only 1 of the agency's 3 routes .* it is the only one/);
  });

  it('#1832: every route meeting it gets no note; none meeting it also gives the loosest night grade (#2066)', async () => {
    const all = list;
    list = [all[0]];
    expect((await ask(60)).note).toBeUndefined();
    list = [route('9', 120 as never, fig('no service', null))];
    expect((await ask(60)).note).toBe(MCP_ANSWER_NOTES.noNightRoute(agency, 60, 'Weekday', NIGHT_GRADE_WIDEST));
  });

  it("#1837: a zone's last day says to give the date and its hours together", () => {
    expect(MCP_ANSWER_NOTES.zoneLastDay('2026-12-31')).toBe(
      "This zone runs until its last day, December 31, 2026, and not after it. Give that date and the zone's serviceHours together whenever you say whether or how long it runs.");
  });

  it('#1821: the instructions say Atlas has no alerts or cancellations', () => {
    expect(INSTRUCTIONS).toContain("Atlas has no service alerts, cancellations or detours.");
  });
});
