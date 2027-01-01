/**
 * #1750 (Atlas-Internal#1750): routes_near with "now" in the small hours mixed two service days: the now figure read
 * the previous day's overnight (Sunday at 4:42 AM Monday) while each route's first and last trips came from the new
 * day's file (weekdayService, always Weekday). One "now" answer now reads one service day throughout, the day
 * serviceDayOf gives (shared/serviceDay.ts, as every other "now" tool reads it), and says which day it is.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryStore, ordinaryDates } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, any> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// Sunday's own rows for the same route. A figure is read from many stamps (headwayByPeriod, stretchPeriodHeadway,
// the route and direction filter values, coverage), so every stamp's late and overnight value becomes Sunday's own
// (44 and 55); changing headwayByPeriod alone left the weekday stretch value (every 10 min) showing, which is how
// this test first failed. The hourly fields are keyed by service hour instead (late 23-25, overnight 26-29).
// nightService60 is Sunday rows' own verdict (every 55 overnight passes the 60 grade, as the pipeline stamps it);
// that makes the route all-night on Sunday, so its span reads "Runs all night" with the 55 figure, as
// route_frequency gives it (#1867), never a first trip. The weekday rows have no night grade, so that shape can
// only come from Sunday's rows.
const sundayPeriod = (node: any, field = ''): any => {
  if (Array.isArray(node)) return node.map(v => sundayPeriod(v, field));
  if (!node || typeof node !== 'object') return node;
  return Object.fromEntries(Object.entries(node).map(([k, v]) => {
    if (k !== 'late' && k !== 'overnight') return [k, sundayPeriod(v, k)];
    const every = k === 'late' ? 44 : 55;
    if (typeof v === 'boolean') return [k, /OneGap/i.test(field) ? false : true];
    if (/Range/i.test(field) || (v && typeof v === 'object')) return [k, { min: every, max: every }];
    return [k, every];
  }));
};
const sundayFeatures = lineFeatures.map(f => {
  const p = sundayPeriod(JSON.parse(JSON.stringify(f.properties)));
  p.day = 'Sunday';
  p.nightService60 = true;
  p.departuresByHour = { ...Object.fromEntries(Array.from({ length: 16 }, (_, i) => [String(8 + i), 2])), '24': 1, '25': 1, '26': 1, '27': 1, '28': 1, '29': 1 };
  for (const byHour of [p.headwayByHour, p.maxGapByHour]) {
    if (!byHour) continue;
    for (const h of ['23', '24', '25']) byHour[h] = 44;
    for (const h of ['26', '27', '28', '29']) byHour[h] = 55;
  }
  return { ...f, properties: p };
});
const stopFeatures = [{ geometry: { type: 'Point', coordinates: [-79.39, 43.65] }, properties: { stopId: 's0', stopName: 'Yonge St at Finch Ave West', routeIds: ['29'] } }];
const AGENCY = { slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', cities: ['Toronto, Ontario'], lastFeedExpiry: '20271231', center: [43.65, -79.38] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { ttc: { shortName: 'TTC', parentAgency: null, timezone: 'America/Toronto' } }, files: { ttc: [...lineFeatures, ...sundayFeatures, ...stopFeatures] as never }, serviceDates: ordinaryDates('ttc', '20261212') }));
  const { handlers } = await import('./tools');
  return handlers;
}

afterEach(() => { delete process.env.ATLAS_MCP_NOW_AT; });

// Monday 2026-12-14 in America/Toronto (EST, UTC-5): 1:30 and 4:30 AM are still Sunday's service (Late, then
// Overnight, written 25:30 and 28:30); 6:10 AM is Monday's own Weekday service.
const MONDAY = (utcHour: number, minute: number) => String(Date.UTC(2026, 11, 14, utcHour, minute) / 1000);
const route29 = async (handlers: Awaited<ReturnType<typeof setup>>, iso: string) => {
  process.env.ATLAS_MCP_NOW_AT = iso;
  const res = await handlers.routes_near({ agency: 'TTC', place: 'Yonge St at Finch Ave West', when: 'now' }) as Record<string, any>;
  return { res, route: res.routes.find((r: any) => r.route === '29') };
};

describe('routes_near "now" reads one service day (#1750)', () => {
  it('Monday 1:30 AM is Sunday Late throughout: Sunday span, Sunday figure, day named', async () => {
    const { res, route } = await route29(await setup(), MONDAY(6, 30));
    expect(res.day).toBe('Sunday');
    expect(res.now.used).toContain('Sunday');
    expect(route.weekdayService).toBeUndefined();
    // Sunday runs all night (see the fixture), so the span is the all-night line with Sunday's overnight figure.
    expect(route.service.first).toBeNull();
    expect(route.service.runsAllNight).toContain('55');
    expect(route.now).toContain('44');
  });

  it('Monday 4:30 AM is Sunday Overnight throughout, not Sunday overnight beside weekday first and last trips', async () => {
    const { res, route } = await route29(await setup(), MONDAY(9, 30));
    expect(res.day).toBe('Sunday');
    expect(route.weekdayService).toBeUndefined();
    expect(route.service.first).toBeNull();
    expect(route.service.runsAllNight).toContain('55');
    expect(route.now).toContain('55');
  });

  it('Monday 6:10 AM is Weekday throughout', async () => {
    const { res, route } = await route29(await setup(), MONDAY(11, 10));
    expect(res.day).toBe('Weekday');
    expect(route.service).toBeUndefined();
    expect(route.weekdayService.first).toContain('6 AM');
  });

  it('without "now" the answer is unchanged: weekdayService from the Weekday file', async () => {
    const handlers = await setup();
    const res = await handlers.routes_near({ agency: 'TTC', place: 'Yonge St at Finch Ave West' }) as Record<string, any>;
    const route = res.routes.find((r: any) => r.route === '29');
    expect(res.day).toBeUndefined();
    expect(route.weekdayService.first).toContain('6 AM');
    expect(res.weekdayServiceNote).toContain('weekdayService');
  });
  it('CIV-7155: on a day Atlas has no figures for, "now" still names the next part of the day, and never says the route does not run', async () => {
    const { res, route } = await route29(await setup(), String(Date.UTC(2026, 11, 12, 17, 0) / 1000)); // Saturday noon
    expect(route.now).toMatch(/^Atlas has no Saturday figures for this route/);
    expect(res.nowNote).toMatch(/has no figures today for some of these routes.*The next part of the day is/);
    expect(res.nowNote).not.toMatch(/No scheduled service/);
  });
});
