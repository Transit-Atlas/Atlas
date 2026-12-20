// CIV-6222 (Live said no TTC 86 was running when ten were out): a route Live doesn't read never reads "none running"; both pages say
// why a route has no vehicle through one function.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/liveFollowsHere', () => ({ liveFollowsHere: (_slug: string, route: string) => route === '504' }));

import { liveRouteEmptyNoteFor } from '../liveVehicles/useSelectedRouteNotes';

const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');

describe('why a route has no vehicle (CIV-6222)', () => {
  it("a route Live doesn't read says so, never that none is running", () => {
    const note = liveRouteEmptyNoteFor('TTC', 'ttc', '86', false);
    expect(note).not.toMatch(/running/);
    expect(note).toMatch(/^Live doesn’t cover TTC 86\./);
  });
  it('a route Live reads, on a feed that answered, says none is running; a failed feed says it can’t load', () => {
    expect(liveRouteEmptyNoteFor('TTC', 'ttc', '504', false)).toBe('No TTC 504 vehicles are running right now.');
    expect(liveRouteEmptyNoteFor('TTC', 'ttc', '504', true)).toBe('Unable to load');
  });
  it('main Live and Studio both ask the one function, never the bare notice with "read" assumed', () => {
    expect(read('studio/RouteRightNow.tsx')).toContain('liveRouteEmptyNoteFor(agencyNameBySlug(agencies, slug), slug, routeShortName, feed.error != null)');
    expect(read('studio/RouteRightNow.tsx')).not.toContain('liveRouteEmptyNotice(');
    expect(read('live/liveVehicles/useSelectedRouteNotes.ts')).toContain('return liveRouteEmptyNoteFor(agencyNameBySlug(agencies, slug), slug, routeShortName, errorBySlug[slug] != null)');
  });
});
