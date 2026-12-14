/**
 * CIV-5536 (Atlas-Internal#1721): routes_by_hours answers "which routes run later than 1:30 AM" with ends_after, the last trip
 * (starts_after tests the first).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const features = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

describe('routes_by_hours ends_after (CIV-5536)', () => {
  it('keeps a route whose last trip is after the time, and drops one whose last trip is before it', async () => {
    const data = await import('./atlasData');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
    const a = (await data.findAgency('FX'))!;
    const lastAt = (last: string) => async (r: { span: { first: string | null; last: string | null; breaks: string[] } | null }) => (r.span ? { ...r.span, last } : null);
    const late = await data.routesByHours(a, 'Weekday', null, null, lastAt('1:57 AM (after midnight)'), data.serviceNightClock(data.parseClock('01:30')));
    expect(late.map(r => r.route)).toContain('29');
    const early = await data.routesByHours(a, 'Weekday', null, null, lastAt('11:40 PM'), data.serviceNightClock(data.parseClock('01:30')));
    expect(early.map(r => r.route)).not.toContain('29');
  });
  it('the tool takes ends_after and says starts_after tests the first trip', () => {
    const defs = readFileSync(join(import.meta.dirname, 'toolDefs.ts'), 'utf8');
    expect(defs).toMatch(/ends_after: \{ type: 'string'/);
    expect(defs).toMatch(/starts_after[^}]*first trip; for routes still running after a time, use ends_after/);
  });
});

