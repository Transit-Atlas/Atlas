import { describe, expect, it } from 'vitest';
import { routeIsRecorded } from './liveCoverage';

describe('routeIsRecorded (CIV-1928)', () => {
  // CIV-5248: the cloud recorder keeps every TTC route, and its filter now decides; a filtered recorder (York Region's Viva) still says no.
  it('knows every TTC route is recorded, and a route outside a filtered recorder is not', () => {
    expect(routeIsRecorded('ttc', ['504'])).toBe(true);
    expect(routeIsRecorded('ttc', ['29'])).toBe(true);
    expect(routeIsRecorded('yrt', ['29'])).toBe(false);
  });
  it('counts every route of an agency whose feed keeps them all, and none of an agency Live does not record', () => {
    expect(routeIsRecorded('hamilton', ['5829'])).toBe(true);
    expect(routeIsRecorded('not-recorded', ['1'])).toBe(false);
  });
});
