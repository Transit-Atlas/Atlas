// CIV-6222 (Live said no TTC 86 was running when ten were out): a route Live doesn't read never reads "none running"; both pages say
// why a route has no vehicle through one function.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/liveFollowsHere', () => ({ liveFollowsHere: (_slug: string, route: string) => route === '504' || route === '1' }));

import { liveRouteEmptyNoteFor, scheduledNowOrLoading } from '../liveVehicles/useSelectedRouteNotes';
import { STUDIO_ROUTE_PANEL_PENDING } from '../../../../shared/liveWording';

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
  it('a route the timetable has running now, with no vehicle, has no reading, never none running (TTC 1 and 2, the subway)', () => {
    const note = liveRouteEmptyNoteFor('TTC', 'ttc', '1', false, true);
    expect(note).not.toMatch(/running/);
    expect(note).toBe(STUDIO_ROUTE_PANEL_PENDING.noReading);
    // Not scheduled now (TTC 300 by day): none running, as before; a failed feed still says it can't load.
    expect(liveRouteEmptyNoteFor('TTC', 'ttc', '1', false, false)).toBe('No TTC 1 vehicles are running right now.');
    expect(liveRouteEmptyNoteFor('TTC', 'ttc', '1', true, true)).toBe('Unable to load');
  });
  it('while the timetable is still loading it can\'t tell, so never none running (Studio, TTC 1, for its first seconds)', () => {
    expect(scheduledNowOrLoading(undefined, 'ttc', '1')).toBeNull();
    expect(scheduledNowOrLoading({ type: 'FeatureCollection', features: [] }, 'ttc', '1')).toBe(false);
    expect(liveRouteEmptyNoteFor('TTC', 'ttc', '1', false, null)).toBe(STUDIO_ROUTE_PANEL_PENDING.noReading);
    expect(liveRouteEmptyNoteFor('TTC', 'ttc', '1', true, null)).toBe('Unable to load');
  });
  it('main Live and Studio both ask the one function, never the bare notice with "read" assumed', () => {
    expect(read('studio/RouteRightNow.tsx')).toContain('liveRouteEmptyNoteFor(agencyNameBySlug(agencies, slug), slug, routeShortName, feed.error != null, scheduledNowOrLoading(geo, slug, routeShortName))');
    expect(read('studio/RouteRightNow.tsx')).not.toContain('liveRouteEmptyNotice(');
    expect(read('live/liveVehicles/useSelectedRouteNotes.ts')).toContain('return liveRouteEmptyNoteFor(agencyNameBySlug(agencies, slug), slug, routeShortName, errorBySlug[slug] != null, scheduledNowOrLoading(routeLayer(slug), slug, routeShortName))');
  });
});
