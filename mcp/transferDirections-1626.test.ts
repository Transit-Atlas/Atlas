/**
 * Transit-Atlas/Atlas-Internal#1626 (CIV-5267): transfer_waits read every same-name stop and both directions together, so
 * TTC 7 to Line 2 at Bathurst gave a typical wait of 0 (the next train either way). Trips are now grouped by their route's
 * direction, each pair of directions its own row.
 */
import { describe, expect, it } from 'vitest';
import { byDirection } from './transferTools';

const dirs = new Map([
  ['waterfront', { dir: '1', name: 'Waterfront' }],
  ['king george', { dir: '0', name: 'King George' }],
  ['production way-university', { dir: '0', name: 'Production Way-University' }],
  ['edmonds', { dir: '0', name: 'Edmonds' }],
]);
const dep = (headsign: string | null, start = 0) => ({ headsign, start });

describe("transfer_waits reads one direction at a time (#1626)", () => {
  it("groups a line's branches and short turns one way as one direction, named for its destinations", () => {
    const g = byDirection([dep('Expo Line To King George'), dep('Expo Line To King George'), dep('Expo Line To Production Way-University'), dep('Expo Line To Edmonds'), dep('Expo Line To Waterfront')], dirs);
    expect([...g.values()].map(x => [x.label, x.items.length])).toEqual([
      ['to King George, Production Way-University and 1 more', 4],
      ['to Waterfront', 1],
    ]);
  });
  it('a headsign matching no row destination is its own direction, named as it reads', () => {
    const g = byDirection([dep('Special to Depot'), dep('Expo Line To Waterfront')], dirs);
    expect([...g.values()].map(x => x.label)).toEqual(['to Special to Depot', 'to Waterfront']);
  });
  it('matches the destination at the end of the headsign only', () => {
    expect([...byDirection([dep('Waterfront Express to King George')], dirs).values()][0].label).toBe('to King George');
  });
});
