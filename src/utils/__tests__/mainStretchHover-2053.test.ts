import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../../../shared/cardTypes';
import { mainStretchHover } from '../../../shared/routeCardTrunk';

/** Atlas-Internal#2053: a Shared stretch row's hover lights the main stretch its figure is read from. */
describe('mainStretchHover', () => {
  const row = (headsign: string, stopOrder: string[], trunkStopMask?: string) => ({ headsign, stopOrder, trunkStopMask, tier: '15', headway: 15 }) as unknown as ShapeProperties;

  it('takes the marked stops, and the destinations that run them', () => {
    const rows = [row('Langley', ['a', 'b', 'c', 'x'], '1*3,'), row('Fleetwood', ['a', 'b', 'c', 'y'], '1*3,'), row('Depot', ['z', 'a'], ',1')];
    expect(mainStretchHover(rows, [])).toEqual({ sharedStopIds: ['a', 'b', 'c'], headsigns: ['Langley', 'Fleetwood'] });
  });

  it('adds a later section every branch runs, where they meet again', () => {
    const rows = [row('Via Grandravine', ['a', 'b', 'x', 'c', 'd'], '1*2,,,'), row('Via Arleta', ['a', 'b', 'y', 'c', 'd'], '1*2,,,')];
    expect(mainStretchHover(rows, rows)?.sharedStopIds).toEqual(['a', 'b', 'c', 'd']);
  });

  it('is null where the release marks no main stretch', () => {
    expect(mainStretchHover([row('A', ['a', 'b'])], [])).toBeNull();
  });
});
