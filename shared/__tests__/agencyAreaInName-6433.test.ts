import { describe, expect, it } from 'vitest';
import { agencyCardTitle } from '../agencyName';

/**
 * CIV-6433: Somerset County Transportation's display area ("Somerset County", CIV-6403) is set but never printed, by
 * Ryan's rule (rules-wording.md:95, CIV-5338): "Hidden where the name already says the place (King County Metro)". This pins
 * it, so a missing area here is not read as a bug again, and the same rule still prints the area where the name lacks it.
 */
describe('an agency whose name already says its area shows no area (CIV-6433, CIV-5338)', () => {
  it('Somerset County Transportation reads without "· Somerset County", as King County Metro does', () => {
    expect(agencyCardTitle({ name: 'Somerset County Transportation', displayArea: 'Somerset County' }).secondary).toBeUndefined();
    expect(agencyCardTitle({ name: 'King County Metro', displayArea: 'King County' }).secondary).toBeUndefined();
  });
  it('an area the name lacks still prints (JAUNT · Central Virginia, Hy-Line Cruises · Cape Cod)', () => {
    expect(agencyCardTitle({ name: 'JAUNT', displayArea: 'Central Virginia' })).toEqual({ primary: 'JAUNT', secondary: 'Central Virginia' });
    expect(agencyCardTitle({ name: 'Hy-Line Cruises', displayArea: 'Cape Cod' }).secondary).toBe('Cape Cod');
  });
});
