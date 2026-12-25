/**
 * CIV-7338 (Atlas-Internal#2310): asked at 10:25 PM on a weekday which Calgary routes run every 30 min or better, routes_at_frequency counted the 503,
 * whose last bus had left at 10:21 PM, from the evening's "every 25 min".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gapsNow, longerOfTwoGaps } from '../shared/gapNow';
import { memoryStore } from '../shared/mcpMemoryStore';

const NOW = 22 * 60 + 25;
describe('the longest wait around one minute', () => {
  const row = { directionId: 0, headsign: 'Downtown', departureSpan: { first: 360, last: 1500 } };
  it('counts a gap that started in the hour before: buses at 9:50 and 10:40, asked at 10:25', () => {
    expect(gapsNow([{ ...row, maxGapByHour: { 21: 50, 22: 10 } }], NOW)[0]).toMatchObject({ gap: 50, from: 21 * 60, to: 23 * 60 });
  });
  it('goes back past an hour with no bus', () => {
    expect(gapsNow([{ ...row, maxGapByHour: { 20: 110, 21: null, 22: 10 } }], NOW)[0]).toMatchObject({ gap: 110, from: 20 * 60 });
  });
  it('gives no gap where this hour has none', () => {
    expect(gapsNow([{ ...row, maxGapByHour: { 21: 15 } }], NOW)[0].gap).toBeNull();
  });
  it('takes the longer of the gap now and the next one, and none after the last bus', () => {
    expect(longerOfTwoGaps([1340, 1352, 1387], NOW)).toBe(35);
    expect(longerOfTwoGaps([1300, 1330], NOW)).toBeNull();
  });
});

describe('routes_at_frequency asked about now', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('leaves out a route whose service has ended, and says when', async () => {
    const fixture = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
    const route = (id: string, ended: boolean) => fixture.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: { ...f.properties, routeId: id, routeShortName: id, routeLongName: `Route ${id}`, maxGapByHour: ended ? { 20: 12, 21: 12 } : { 20: 12, 21: 12, 22: 12 }, departureSpan: { first: 360, last: ended ? 1321 : 1500 } } }));
    const data = await import('./atlasData');
    const agency = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.65, -79.43] as [number, number] };
    data.useStore(memoryStore({ catalog: [agency], meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture: JSON.parse(JSON.stringify([...route('A', false), ...route('B', true)])) } }));
    vi.stubEnv('ATLAS_MCP_NOW_AT', String(Date.parse('2026-12-23T03:25:00Z') / 1000)); // Tuesday 10:25 PM in Toronto
    const { handlers } = await import('./tools');
    const res = await handlers.routes_at_frequency({ agency: 'FX', period: 'now', every: 30 }) as { meetingCount: number; meeting: Array<{ route: string; rightNow: string }>; notThisOftenNow: Array<{ route: string; rightNow: string }> };
    expect(res.meetingCount).toBe(1);
    expect(res.meeting[0]).toMatchObject({ route: 'A' });
    expect(res.meeting[0].rightNow).toMatch(/^longest wait 12 min toward .+, from 9 to 11 PM/);
    expect(res.notThisOftenNow[0]).toMatchObject({ route: 'B' });
    expect(res.notThisOftenNow[0].rightNow).toMatch(/^last bus toward .+ left at 10:01 PM/);
  });
});
