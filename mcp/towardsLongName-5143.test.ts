import { describe, expect, it } from 'vitest';
import { formatBranchLabel } from '../shared/format';
import { towardsOfDeparture } from './tripData';

// CIV-5143: Bangor's O loop reads its route's full name as its headsign ("Route O - BBOE"), which names no destination.
// The card shows none; a stop's departures in the MCP (stop_frequency's towards) must show none either.
describe('a headsign that is the route full name names no destination (CIV-5143)', () => {
  it('the card and the MCP departure both give no destination', () => {
    expect(formatBranchLabel('Route O - BBOE', 'O', 'Route O - BBOE')).toBe('');
    expect(towardsOfDeparture('Route O - BBOE', 'O', 'Route O - BBOE')).toBe('');
  });
  it('a real destination is still named', () => {
    expect(towardsOfDeparture('Capehart', 'A', 'Route A - Capehart')).toBe('Capehart');
  });
});
