/**
 * CIV-5431: the vehicle marker's two HTML strings (the dot and the labelled pill) are built by one shell and one arrow
 * helper. Each case renders the same as before: the fixture is the old function's output for every status, heading and
 * size, compared with whitespace between and inside tags and style declarations folded (whitespace there draws nothing:
 * the marker is a flex box, so the space around its label is not laid out).
 */
import { describe, expect, it } from 'vitest';
import { VehicleMarkerHtml } from '../mapHtml';
import before from './vehicleMarkerHtml-5431.fixture.json';

const fold = (html: string) => html.replace(/\s+/g, ' ').replace(/\s*([:;<>"])\s*/g, '$1').trim();

describe('VehicleMarkerHtml renders as before (CIV-5431)', () => {
  const cases = Object.entries(before as Record<string, string>);
  it('covers every status, heading, size and an escaped route name', () => expect(cases.length).toBe(48));
  for (const [key, html] of cases) {
    it(key, () => {
      const [status, bearing, hide, route] = key.split('|');
      const v = { status, bearing: bearing === 'null' ? null : Number(bearing), routeShortName: route } as never;
      expect(fold(VehicleMarkerHtml(v, hide === 'true'))).toBe(fold(html));
    });
  }
});
