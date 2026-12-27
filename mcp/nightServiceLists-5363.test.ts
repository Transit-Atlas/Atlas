/**
 * CIV-5363 (#1674) and CIV-5364 (#1675): night_service lists a route that meets the Night Service rule but whose Overnight has no
 * regular frequency apart from the others (OC Transpo 45 at 90: "some trips (8), but no regular frequency"), still in the page's
 * count; and names the routes with Overnight service that miss the grade, so "which don't" is answered from Atlas.
 */
import { describe, expect, it, vi } from 'vitest';

const agency = { slug: 'octranspo', name: 'OC Transpo' };
const fig = (shown: string, waitMinutes: number | null) => ({ hours: '', shown, waitMinutes });
const route = (name: string, night: number | null, overnight: ReturnType<typeof fig>) => ({
  key: name, name, shortName: name, longName: null, mode: 'Bus', routeIds: [name], night: night ?? undefined,
  figures: { late: fig('every 30 min', 30), overnight },
});
const list = [
  route('1', 30, fig('every 30 min', 30)),
  route('45', 90, fig('some trips (8), but no regular frequency', null)),
  route('61', 120 as never, fig('some trips (2), but no regular frequency', null)),
  route('7', null, fig('some trips (1), but no regular frequency', null)),
  route('9', null, fig('no service', null)),
];

vi.mock('./toolHelpers', async orig => ({ ...(await orig<typeof import('./toolHelpers')>()), needAgency: async () => agency, validThrough: () => '2027-04-17' }));
vi.mock('./atlasData', async orig => ({ ...(await orig<typeof import('./atlasData')>()), routeList: async () => list }));
// night_service also reads the timetable for trips the rows don't count (Atlas-Internal#2073); these fixtures have none.
vi.mock('./tripData', async orig => ({ ...(await orig<typeof import('./tripData')>()), routeTripStarts: async () => null }));

const { nightHandlers } = await import('./nightTools');
const ask = async (every: number, notMeeting?: boolean) => nightHandlers.night_service({ agency: 'OC Transpo', every, ...(notMeeting ? { not_meeting: true } : {}) }) as Promise<Record<string, any>>;

describe('night_service lists (CIV-5363, CIV-5364)', () => {
  it('a route that meets the rule with no regular Overnight figure is counted but listed apart', async () => {
    const r = await ask(90);
    expect(r.routesRunningThroughNight).toBe(2);
    expect(r.routes.map((x: { route: string }) => x.route)).toEqual(['1']);
    expect(r.routesMeetingRuleWithoutRegularOvernight.map((x: { route: string }) => x.route)).toEqual(['45']);
    expect(r.routesMeetingRuleWithoutRegularOvernightNote).toMatch(/never say they run/);
  });

  it('names the routes with Overnight service that miss the grade, and counts the rest', async () => {
    const r = await ask(30, true);
    // CIV-7341: the 45 runs every 90, so it's named at that looser grade and in no other list.
    expect(r.routesNotMeetingGrade.map((x: { route: string }) => x.route)).toEqual(['7', '61']);
    expect(r.routesAtLooserGrade.map((x: { route: string }) => x.route)).toEqual(['45']);
    expect(r.routesNotMeetingGrade.find((x: { route: string }) => x.route === '7').overnight).toMatch(/some trips/);
    expect(r.routesNotMeetingGradeNote).toMatch(/other route has no Overnight service/);
    // Left out, only their count, with the way to name them.
    const short = await ask(30);
    expect(short.routesNotMeetingGrade).toBe(3);
    expect(short.routesNotMeetingGradeNote).toMatch(/not_meeting true to name them, never from memory/);
    expect(r).not.toHaveProperty('routesMeetingRuleWithoutRegularOvernight');
  });
});
