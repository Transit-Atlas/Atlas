/**
 * #2284 (CIV-4464): routes_by_hours gives and filters on the same first trip as route_frequency, the timetable's first
 * departure (routeServiceSpan), so a trip before Atlas's 5 AM day start counts (PRT 1 at 4:30 AM read "during the 5 AM hour").
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const features = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

describe('routes_by_hours reads the first trip route_frequency gives (#2284)', () => {
  it('a 4:30 AM first trip is named and filtered as 4:30 AM, not the 5 AM hour', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
    const a = (await data.findAgency('FX'))!;
    const early = async (r: { span: { first: string | null; last: string | null; breaks: string[] } | null }) => (r.span ? { ...r.span, first: '4:30 AM' } : null);
    const plain = await data.routesByHours(a, 'Weekday', null, 285);
    expect(plain.map(r => r.route)).toContain('29');
    expect((await data.routesByHours(a, 'Weekday', null, 285, early)).map(r => r.route)).not.toContain('29');
    const listed = (await data.routesByHours(a, 'Weekday', null, 260, early)).find(r => r.route === '29');
    expect(listed?.first).toBe('4:30 AM');
  });

  it('both tools take the timetable first through routeServiceSpan, the one path', () => {
    const src = (readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8') + readFileSync(join(import.meta.dirname, 'routeSpanTools.ts'), 'utf8'));
    expect(src.match(/routeFirstDeparture\(/g)).toHaveLength(1);
    expect(src).toMatch(/routesByHours\([^)]*routeServiceSpan\(/);
    // CIV-7012: service is that span with its breaks added.
    // CIV-7740: that span is lineHours', which reads the same path, and the lists read the hours the build makes with it.
    expect(src).toMatch(/const \{ span: hours, [^\n]* \} = await lineHours\(a, r, found, dayType,/);
    expect(src).toMatch(/const span = hours && [^\n]*withoutListedTrips\(hours, directionSpans\) : hours;/);
    expect(readFileSync(join(import.meta.dirname, 'lineHours.ts'), 'utf8')).toMatch(/const given = [^\n]*readServiceSpan\(slug, found, day\)/);
    expect(readFileSync(join(import.meta.dirname, 'splitBuild.ts'), 'utf8')).toMatch(/hoursOf\(\(await lineHours\(/);
    expect(src).toMatch(/const service = span && \{ \.\.\.span,/);
    expect(src).toMatch(/service: allNight \? [^\n]* : service,/);
  });
});
