import { describe, it, expect } from 'vitest';
import { countryForRegion } from '../regionCountry.js';

describe('countryForRegion', () => {
  it('maps Canadian provinces/territories to Canada', () => {
    expect(countryForRegion('Ontario')).toBe('Canada');
    expect(countryForRegion('Yukon')).toBe('Canada');
  });

  it('maps US states and DC to United States', () => {
    expect(countryForRegion('California')).toBe('United States');
    expect(countryForRegion('Washington DC')).toBe('United States');
  });

  it('maps known non-North-American regions to their country', () => {
    expect(countryForRegion('Jalisco')).toBe('Mexico');
    expect(countryForRegion('Grand Est')).toBe('France');
    expect(countryForRegion('Nouvelle-Aquitaine')).toBe('France');
    expect(countryForRegion('Pays de la Loire')).toBe('France');
    expect(countryForRegion('Wallonia')).toBe('Belgium');
    expect(countryForRegion('Basque Country')).toBe('Spain');
  });

  it('returns null for unmapped or missing regions', () => {
    expect(countryForRegion('Nowhere Land')).toBeNull();
    expect(countryForRegion(null)).toBeNull();
    expect(countryForRegion(undefined)).toBeNull();
  });
});
