// CIV-5438 (Atlas-Internal#1943; Strategy 2026-12-16): Brampton's route cards read Westbound/Eastbound where its buses are signed
// North and South (3: MCLAUGHLIN NORTH / MCLAUGHLIN SOUTH), and Calgary 720 the same. Each listed route takes the compass word its own
// headsigns carry in both directions, through the existing per-route directionLabels setting; the general rule is unchanged.
import { describe, expect, it } from 'vitest';
import brampton from '../../config/agencies/brampton.json';
import calgary from '../../config/agencies/calgary.json';
import miway from '../../config/agencies/miway.json';
import { labelDirectionGroups } from '../directionLabel';
import { routeDirectionOverrides } from '../routeCardDirectionGroups';

const OPPOSITE: Record<string, string> = { Northbound: 'Southbound', Southbound: 'Northbound', Eastbound: 'Westbound', Westbound: 'Eastbound' };
const agencies = [brampton, calgary] as unknown as Array<{ slug: string; directionLabels: Record<string, Record<string, string>>; exceptionNotes: Record<string, { reason: string; issue: string; date: string }> }>;

describe("direction words from the agency's own signs (CIV-5438)", () => {
  it('every listed route names an opposite compass pair, with the reason, link and date', () => {
    for (const a of agencies) {
      expect(a.exceptionNotes.directionLabels).toMatchObject({ issue: expect.stringContaining('/issues/1943'), date: '2026-12-20' });
      for (const [route, byDir] of Object.entries(a.directionLabels)) {
        const [l0, l1] = [byDir['0'], byDir['1']];
        expect(OPPOSITE[l0], `${a.slug} ${route}`).toBe(l1);
      }
    }
  });

  it('Brampton 3 reads Northbound / Southbound even though its ends lie further apart east-west', () => {
    const line = (dir: number, from: [number, number], to: [number, number]): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [from, to] }, properties: { directionId: dir } });
    const f = [line(0, [-79.70, 43.66], [-79.78, 43.70]), line(1, [-79.78, 43.70], [-79.70, 43.66])];
    expect(Object.fromEntries(labelDirectionGroups(f, [0, 1]))).toEqual({ 0: 'Westbound', 1: 'Eastbound' });
    const { directionLabels } = routeDirectionOverrides(agencies, 'brampton', '3');
    expect(Object.fromEntries(labelDirectionGroups(f, [0, 1], directionLabels))).toEqual({ 0: 'Northbound', 1: 'Southbound' });
  });

  it('Calgary 720 reads Northbound / Southbound', () => {
    expect(routeDirectionOverrides(agencies, 'calgary', '720').directionLabels).toEqual({ 0: 'Northbound', 1: 'Southbound' });
  });

  // CIV-7056 gives these two a row per direction, so their cards name the directions for the first time.
  it.each(['103', '109'])("MiWay %s reads Northbound / Southbound, as its signs do (N Express, S Express)", route => {
    expect(routeDirectionOverrides([miway], 'miway', route).directionLabels).toEqual({ 0: 'Northbound', 1: 'Southbound' });
  });
});
