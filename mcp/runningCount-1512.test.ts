/**
 * #1512: "routes running in a part of the day" is one count. routes_at_frequency's routesRunningInPeriod,
 * route_standards' tested total and rank_agencies' share base all come from hasPeriodWait, so an assistant never has two
 * counts for one agency and part of the day (round 5: NJ Transit 249 against 210, York Region Transit 45 against 41).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURES = ['ttc-29-weekday.json', 'cta-35-weekday-civ4255.json', 'cta-green-weekday.json', 'go-lw-weekday.json', 'bart-yellow-weekday.json'];
const features = FIXTURES.flatMap(f => (JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', f), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> }).features
  .map(x => ({ ...x, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } })));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

let handlers: Record<string, (a: Record<string, unknown>) => Promise<any>>;
let runs: typeof import('./atlasData')['hasPeriodWait'];

beforeAll(async () => {
  const data = await import('./atlasData');
  const { indexAgency } = await import('./localData');
  const base = { catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } };
  data.useStore(memoryStore(base));
  const index = [await indexAgency((await data.availableAgencies())[0], null)];
  data.useStore(memoryStore({ ...base, index }));
  handlers = (await import('./tools')).handlers as never;
  runs = data.hasPeriodWait;
});

describe('one running count (#1512)', () => {
  it('routes_at_frequency, route_standards and rank_agencies give the same routes running', async () => {
    for (const every of [10, 15, 30]) {
      for (const period of ['AM peak', 'Midday', 'Evening', 'Late']) {
        const freq = await handlers.routes_at_frequency({ agency: 'FX', period, every });
        const std = await handlers.route_standards({ agency: 'FX', every, periods: [period] });
        const rank = await handlers.rank_agencies({ period, every, region: 'Ontario', country: 'Canada', agency: 'FX', limit: 1 });
        const mine = (rank.ranking as Array<{ agency: string; routesRunningInPeriod: number; routesMeeting: number }>).find(r => r.agency === 'Fixture Transit') ?? rank.askedAgency;
        expect(std.tested, `${period} every ${every}: route_standards`).toBe(freq.routesRunningInPeriod);
        expect(mine.routesRunningInPeriod, `${period} every ${every}: rank_agencies`).toBe(freq.routesRunningInPeriod);
        expect(mine.routesMeeting).toBe(freq.meeting.length);
        expect(std.tested + std.notRunningInSpan + (std.someTripsOnlyRoutes?.length ?? 0)).toBe(std.routesOnDay);
      }
    }
  });

  it('a route with some trips but no frequency figure is not running, and route_standards names it apart', async () => {
    expect(runs({ waitMinutes: null })).toBe(false);
    expect(runs({ waitMinutes: 12 })).toBe(true);
    const std = await handlers.route_standards({ agency: 'FX', every: 15, periods: ['Late'] });
    const apart = (std.someTripsOnlyRoutes ?? []) as string[];
    // CIV-5272: named apart from the routes with no trip, never in both lists.
    for (const r of apart) expect(std.notRunningRoutes ?? []).not.toContain(r);
    expect(apart.length > 0).toBe(std.someTripsOnlyNote != null);
  });
});
