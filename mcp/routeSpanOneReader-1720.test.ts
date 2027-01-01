/**
 * #1720 (CIV-5535): routes_near and sameNameRoutes read a route's published span on their own, so HSR 05's last trip read
 * 1:40 AM there and 1:57 AM in routes_by_hours. Every reader now takes its first and last trips from the shared
 * routeServiceSpan, passed in as spanOf; no file under mcp/atlasData returns a route's raw span as its service.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = join(import.meta.dirname, 'atlasData');
const RAW_SPAN_AS_SERVICE = /(?:Promise\.resolve\(\w+\.span\)|:\s*\w\.span\s*;)/;

describe('one reader for a route\'s first and last trips (#1720)', () => {
  it('no atlasData reader gives a route\'s raw span as its service', () => {
    for (const f of readdirSync(DIR).filter(n => n.endsWith('.ts') && !n.endsWith('.test.ts'))) {
      expect(readFileSync(join(DIR, f), 'utf8'), f).not.toMatch(RAW_SPAN_AS_SERVICE);
    }
  });
  it('routes_near and route_frequency\'s same-name routes pass routeServiceSpan in', () => {
    const tools = readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8') + readFileSync(join(import.meta.dirname, 'nearTools.ts'), 'utf8');
    // CIV-7339: one call now serves every kind of question, so the hours and the list must be read for the same day, Weekday when none is asked.
    expect(tools).toMatch(/const day = [^;]*\?\? 'Weekday'/);
    expect(tools).toMatch(/data\.routesNear\([^;]*w => routeServiceSpan\(a\.slug, w, day\), day, /);
    expect(tools).toMatch(/data\.sameNameRoutes\(a, dayType, r, o => routeServiceSpan\(a\.slug, o, dayType\)\)/);
  });
});
