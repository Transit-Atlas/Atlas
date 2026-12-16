/**
 * #1750 (Atlas-Internal#1750): routes_near with "now" in the small hours mixed two service days: the now figure read
 * the previous day's overnight (Sunday at 4:42 AM Monday) while each route's first and last trips came from the new
 * day's file (weekdayService, always Weekday). One "now" answer now reads one service day throughout, the day
 * serviceDayOf gives (shared/serviceDay.ts, as every other "now" tool reads it), and says which day it is.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, any> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
// Sunday's own rows for the same route: first buses in the 8 AM hour, not the weekday 6 AM hour, and its own late
// and overnight figures, so a span or figure read from the wrong day's file shows.
const sundayFeatures = lineFeatures.map(f => {
  const p = JSON.parse(JSON.stringify(f.properties));
  p.day = 'Sunday';
  p.departuresByHour = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [String(8 + i), 2]));
  p.headwayByPeriod = { ...p.headwayByPeriod, late: 44, overnight: 55 };
  return { ...f, properties: p };
});
const stopFeatures = [{ geometry: { type: 'Point', coordinates: [-79.39, 43.65] }, properties: { stopId: 's0', stopName: 'Yonge St at Finch Ave West', routeIds: ['29'] } }];
const AGENCY = { slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', cities: ['Toronto, Ontario'], lastFeedExpiry: '20271231', center: [43.65, -79.38] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { ttc: { shortName: 'TTC', parentAgency: null, timezone: 'America/Toronto' } }, files: { ttc: [...lineFeatures, ...sundayFeatures, ...stopFeatures] as never } }));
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
    expect(route.service.first).toContain('8 AM');
    expect(route.now).toContain('44');
  });

  it('Monday 4:30 AM is Sunday Overnight throughout, not Sunday overnight beside weekday first and last trips', async () => {
    const { res, route } = await route29(await setup(), MONDAY(9, 30));
    expect(res.day).toBe('Sunday');
    expect(route.weekdayService).toBeUndefined();
    expect(route.service.first).toContain('8 AM');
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
});
