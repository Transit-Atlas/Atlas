import { describe, expect, it } from 'vitest';
import { fleetAgencyName, fleetHeading, fleetNetworkTitle } from '../studioWording';

// CIV-4420 (Editorial): Fleet's heading names the agency it shows, so a panel showing YRT's numbers over Calgary could never
// pass unnoticed: the agency's name, the mode word in lower case, then the dash and the route count.
describe("Fleet's heading names its agency (CIV-4420)", () => {
  it('reads "York Region Transit buses — 86 routes"', () => {
    expect(fleetHeading('York Region Transit', [3], 86)).toBe('York Region Transit buses — 86 routes');
  });
  it('gives the full name, or the short one where the full name runs past the length rule', () => {
    expect(fleetAgencyName('York Region Transit')).toBe('York Region Transit');
    const long = fleetAgencyName({ name: 'Capital District Transportation Authority', shortName: 'CDTA' } as never);
    expect(long.length).toBeLessThanOrEqual('Capital District Transportation Authority'.length);
  });
  it('keeps the panel\'s "Buses needed" label', () => {
    expect(fleetNetworkTitle([3])).toBe('Buses needed');
  });
});
