import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { centreTimezone, getNowPeriodForTimezone } from '../nowPeriod';

// CIV-5794 (Ryan, Studio Live Halifax, 7:22 PM there, 6:22 PM in Toronto: "what is wrong here"): the map's Time read
// "Now · PM peak" from the viewer's clock while Studio's card read Evening from Halifax's. Now on the map reads the clock
// of the agencies at its centre, the same zone Studio and Live read.
const agencies = [
  { slug: 'halifax', timezone: 'America/Halifax' },
  { slug: 'ttc', timezone: 'America/Toronto' },
  { slug: 'yrt', timezone: 'America/Toronto' },
  { slug: 'nozone' },
];

describe('Now reads the clock of the agencies at the map\'s centre (CIV-5794)', () => {
  it('Halifax at 7:22 PM there is Evening on the map, as on Studio\'s card, not Toronto\'s PM peak', () => {
    const at = new Date('2026-12-14T23:22:00Z');
    const zone = centreTimezone(agencies, ['halifax']);
    expect(zone).toBe('America/Halifax');
    expect(getNowPeriodForTimezone(zone, at)).toBe('evening');
    expect(getNowPeriodForTimezone('America/Toronto', at)).toBe('pmPeak');
  });
  it('agencies sharing a zone give it; different zones, or none known, give the viewer\'s own clock (null)', () => {
    expect(centreTimezone(agencies, ['ttc', 'yrt'])).toBe('America/Toronto');
    expect(centreTimezone(agencies, ['ttc', 'halifax'])).toBeNull();
    expect(centreTimezone(agencies, ['nozone'])).toBeNull();
    expect(centreTimezone(agencies, [])).toBeNull();
  });
  it('the map\'s Now reads that zone (useMapFilters), after a link\'s own agency', () => {
    const src = readFileSync(join(import.meta.dirname, '..', '..', 'apps', 'intervalView', 'useMapFilters.ts'), 'utf8');
    expect(src).toMatch(/useNowPeriod\(periodSetting, nowTimezone \?\? viewTimezone\)/);
    const interval = readFileSync(join(import.meta.dirname, '..', '..', 'apps', 'Interval.tsx'), 'utf8');
    expect(interval).toMatch(/setViewTimezone\(centreTimezone\(/);
  });
});
