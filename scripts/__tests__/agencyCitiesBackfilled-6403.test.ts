import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-6403 (Atlas-Internal#1668): CIV-5354 ranked city lists by stops inside each city's official boundary, but the
// configs were never rewritten, so Community Transit still led with Shoreline. These are the issue's examples, read from
// the configs as written by scripts/feeds/backfill-cities.ts --write.
const cities = (slug: string): string[] => (JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8')) as { cities?: string[] }).cities ?? [];

describe('agency city lists come from the boundary count (CIV-6403, #1668)', () => {
  it("leads with a city the agency serves, not the nearest big neighbour", () => {
    expect(cities('communitytransit')[0]).toBe('Lynnwood, Washington');
    expect(cities('actransit')[0]).toBe('Oakland, California');
  });
  it('lists no neighbour that only sits near a terminal', () => {
    expect(cities('ttc')).toEqual(['Toronto, Ontario']);
    expect(cities('brampton')).not.toContain('Etobicoke, Ontario');
    expect(cities('drt')).not.toContain('Barrie, Ontario');
    expect(cities('yrt')).not.toContain('Etobicoke, Ontario');
  });
});
