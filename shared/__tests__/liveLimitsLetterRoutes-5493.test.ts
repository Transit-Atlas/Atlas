/**
 * CIV-5493 (Atlas-Internal#1703, planner sim PS16-18 on SF Muni): route_reliability's limits said "Live records vehicle
 * positions for every route" while only J, K, L, M, N and T are recorded. The recorded-route reading tried route numbers
 * only, so a letter-named filter found none and fell back to "every route".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coverageLimits, routesRecorded, type LiveCoverage } from '../liveCoverage';

describe('a letter-named route filter lists its routes, not every route (CIV-5493)', () => {
  it('reads the alternatives of a letter filter, numbers as before, and only a catch-all as every route', () => {
    expect(routesRecorded('^(J|K|L|M|N|T)$')).toEqual(['J', 'K', 'L', 'M', 'N', 'T']);
    expect(routesRecorded('^(501|504|505)$')).toEqual(['501', '504', '505']);
    expect(routesRecorded('.+')).toBe('every route');
  });

  it("SF Muni's limits name the six lines", () => {
    const c: LiveCoverage = { slug: 'sfmta', feeds: ['vehicle positions'], routes: routesRecorded('^(J|K|L|M|N|T)$'), firstDay: '2026-12-01', lastDay: '2026-12-12', daysRecorded: 12, recordingNow: true, archiveOnly: false };
    expect(coverageLimits(c, 6)[0]).toBe('Live records only routes J, K, L, M, N, T.');
  });

  it('the MCP reads recorded routes by name for every agency, not only where the stored list is a list', () => {
    const src = readFileSync(join(import.meta.dirname, '../../mcp/liveTools.ts'), 'utf8');
    expect(src).toContain('const recorded = coverage\n    ? recordedRouteNames(a.slug,');
  });
});
