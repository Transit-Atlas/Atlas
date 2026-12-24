import { describe, expect, it } from 'vitest';
import { fleetNetworkTitle } from '../studioWording';

// Fleet's panel heads with the shared agency card's top (AgencyCardHeader, as on Live), so its old
// agency and route count heading helper is gone; the table caption keeps the network title.
describe("Fleet's network title", () => {
  it('keeps the panel\'s "Buses needed" label', () => {
    expect(fleetNetworkTitle([3])).toBe('Buses needed');
  });
});
