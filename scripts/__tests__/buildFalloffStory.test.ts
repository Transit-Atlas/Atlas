/**
 * CIV-5850: buildFalloffStory split the falloff CSV into lines first, so a quoted newline in an agency name cut the
 * row in two (and shifted every later field). It reads through the shared parser now.
 */
import { describe, expect, it } from 'vitest';
import { parseFalloffCsv } from '../research/buildFalloffStory';

describe('falloff CSV (CIV-5850)', () => {
  it('reads quoted commas, doubled quotes and a quoted newline as the CSV says', () => {
    const text = 'slug,name,region,route_km,routes,am_pct,weekday_midday_pct,sat_midday_pct,sun_eve_pct,has_sunday\n"acme, inc","Say ""hi""\nnow",CA,100,10,20,30,40,50,true\nplain,Plain,US,60,5,10,10,10,10,false\n';
    expect(parseFalloffCsv(text)).toEqual([
      { slug: 'acme, inc', name: 'Say "hi"\nnow', region: 'CA', route_km: '100', routes: '10', am_pct: '20', weekday_midday_pct: '30', sat_midday_pct: '40', sun_eve_pct: '50', has_sunday: 'true' },
      { slug: 'plain', name: 'Plain', region: 'US', route_km: '60', routes: '5', am_pct: '10', weekday_midday_pct: '10', sat_midday_pct: '10', sun_eve_pct: '10', has_sunday: 'false' },
    ]);
  });
});
