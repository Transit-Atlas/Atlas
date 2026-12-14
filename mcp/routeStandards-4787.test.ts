/**
 * CIV-4787: route_standards gives each route's figure, first and last trip and pass or fail against a stated frequency over
 * a span. It agrees with routes_at_frequency, pass plus fail is the routes running, and a clock span names the periods it
 * stands for and the routes that start after it opens or end before it closes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { PERIOD_MINUTES } from '../shared/config';
import { TOOL_GROUPS } from '../shared/mcpToolGroups';

const FIXTURES = ['ttc-29-weekday.json', 'cta-35-weekday-civ4255.json', 'cta-green-weekday.json', 'go-lw-weekday.json', 'bart-yellow-weekday.json'];
const features = FIXTURES.flatMap(f => (JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', f), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> }).features
  .map(x => ({ ...x, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } })));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

// #1511: a failing route is a row (a page of them), a passing route its name; `limit: 200` pages every failing row.
type Row = { route: string; name: string; why: string[]; first: string | null; last: string | null; startsAfterSpanOpens?: boolean; endsBeforeSpanCloses?: boolean };
const ALL = { limit: 200 };
let handlers: Record<string, (a: Record<string, unknown>) => Promise<any>>;

beforeAll(async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
  handlers = (await import('./tools')).handlers as never;
});

describe('route_standards (CIV-4787)', () => {
  it('pass plus fail is the routes running, and the routes not running are counted apart', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 15, periods: ['Midday'], ...ALL });
    expect(r.pass + r.fail).toBe(r.tested);
    expect(r.tested + r.notRunningInSpan + (r.someTripsOnlyRoutes?.length ?? 0)).toBe(r.routesOnDay);
    expect(r.passing).toHaveLength(r.pass);
    expect(r.failingRoutes).toHaveLength(r.fail);
    expect(r.failing).toEqual((r.failingRoutes as Row[]).map(x => x.route));
    for (const x of r.failingRoutes as Row[]) expect(x.why.length).toBeGreaterThan(0);
  });

  it('agrees with routes_at_frequency: the routes it passes are the routes that tool lists as meeting', async () => {
    for (const every of [5, 10, 15, 30, 60]) {
      for (const period of ['AM peak', 'Midday', 'Evening']) {
        const std = await handlers.route_standards({ agency: 'FX', every, periods: [period] });
        const freq = await handlers.routes_at_frequency({ agency: 'FX', period, every });
        const passes = [...(std.passing as string[])].sort();
        expect(passes).toEqual((freq.meeting as Array<{ route: string }>).map(m => m.route).sort());
        expect(std.tested).toBe(freq.routesRunningInPeriod);
      }
    }
  });

  it('every tested period must pass: two periods fail a route that misses either', async () => {
    const both = await handlers.route_standards({ agency: 'FX', every: 15, periods: ['Midday', 'Evening'] });
    const mid = await handlers.route_standards({ agency: 'FX', every: 15, periods: ['Midday'] });
    const eve = await handlers.route_standards({ agency: 'FX', every: 15, periods: ['Evening'] });
    const ok = (res: { passing: string[] }) => new Set(res.passing);
    for (const x of ok(both)) { expect(ok(mid).has(x)).toBe(true); expect(ok(eve).has(x)).toBe(true); }
  });

  it('a clock span stands for the periods wholly inside it, names the edge period, and names a route ending before it closes without failing it for that', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 30, from_time: '6 AM', to_time: 'midnight', ...ALL });
    expect(r.periodsTested).toHaveLength(4);
    expect(r.periodsTested.join(' ')).toContain('AM peak');
    expect(r.periodsPartlyInSpan).toHaveLength(1);
    expect(r.periodsPartlyInSpan[0]).toContain('Late');
    expect(r.edgeNote).toContain('Late');
    expect(r.pass + r.fail).toBe(r.tested);
    const early = (r.failingRoutes as Row[]).filter(x => x.endsBeforeSpanCloses);
    for (const x of early) expect(r.endsBeforeSpanCloses).toContain(x.route);
    // Named for information only; with no timetable here (CIV-4813) the span's edge waits can't be read, and the answer says so.
    for (const x of r.failingRoutes as Row[]) expect(x.why.every(w => !/first|last|starts|ends/i.test(w))).toBe(true);
    expect(r.edgeWaitsNote).toMatch(/^First and last waits couldn't be checked for \d+ routes?: Atlas has no published timetable/);
  });

  it('only the period figures decide, as routes_at_frequency does', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 60, periods: ['Midday'], ...ALL });
    expect(r.span).toBe('9 AM to 3 PM');
    for (const x of r.failingRoutes as Row[]) expect(x.why.length).toBeGreaterThan(0);
    expect(r.edgeNote).toContain('first and last waits');
  });

  it('a span with no period wholly inside tests the periods it overlaps, and says so', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 30, from_time: '10:00', to_time: '14:00' });
    expect(r.periodsTested).toHaveLength(1);
    expect(r.wholeOverlapNote).toBeTruthy();
  });

  it('asks for a span or periods, never both and never neither', async () => {
    await expect(handlers.route_standards({ agency: 'FX', every: 15 })).rejects.toThrow(/periods/);
    await expect(handlers.route_standards({ agency: 'FX', every: 15, periods: ['Midday'], from_time: '6:00', to_time: '9:00' })).rejects.toThrow(/periods/);
    await expect(handlers.route_standards({ agency: 'FX', periods: ['Midday'] })).rejects.toThrow(/every/);
  });

  it('reads the periods from the shared table and sits in one tool group, with no booking words', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 30, periods: ['Midday'] });
    expect(PERIOD_MINUTES.midday.start).toBe(540);
    expect(Object.values(TOOL_GROUPS).flat().filter(t => t === 'route_standards')).toHaveLength(1);
    expect(JSON.stringify(r)).not.toMatch(/book|fare|phone/i);
  });

  it('reads first and last waits for a value the map doesn\'t grade, and says where it has no timetable to read them from (CIV-4813)', async () => {
    const odd = await handlers.route_standards({ agency: 'FX', every: 12, periods: ['Midday'] });
    expect(odd.edgeWaitsNote).toMatch(/^First and last waits couldn't be checked for \d+ routes?: Atlas has no published timetable for them here/);
    expect((await handlers.route_standards({ agency: 'FX', every: 15, periods: ['Midday'] })).edgeWaitsNote).toBeUndefined();
  });

  it('names each period the span only partly covers, with its hours', async () => {
    const r = await handlers.route_standards({ agency: 'FX', every: 30, from_time: '6 AM', to_time: 'midnight' });
    expect(r.partlyCoveredPeriodsNote).toBe("Late (11 PM–2 AM) is only partly inside the span: the hours inside it are graded against the same standard, and the wait to the span's edge is checked.");
    expect((await handlers.route_standards({ agency: 'FX', every: 30, periods: ['Midday'] })).partlyCoveredPeriodsNote).toBeUndefined();
  });
});
