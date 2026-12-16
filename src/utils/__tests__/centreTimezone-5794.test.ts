import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOW_PERIOD, getNowPeriodForTimezone, nowPeriodOrAll, nowTimezone } from '../nowPeriod';

// CIV-5794 (Ryan, Studio Live Halifax, 7:22 PM there, 6:22 PM in Toronto: "what is wrong here"): the map's Time read
// "Now · PM peak" from the viewer's clock while Studio's card read Evening from Halifax's. One shared clock now serves
// the map, History and Compare: the open agency's zone, else the nearest agency at the centre, else the nearest in
// view; never the viewer's, and null (Now greyed out) with no agency there.
const agencies = [
  { slug: 'halifax', timezone: 'America/Halifax', center: [44.65, -63.57] as [number, number] },
  { slug: 'ttc', timezone: 'America/Toronto', center: [43.65, -79.38] as [number, number] },
  { slug: 'yrt', timezone: 'America/Toronto', center: [44.0, -79.45] as [number, number] },
  { slug: 'translink', timezone: 'America/Vancouver', center: [49.28, -123.12] as [number, number] },
  { slug: 'winnipeg', timezone: 'America/Winnipeg', center: [49.9, -97.14] as [number, number] },
  { slug: 'nozone', center: [45, -75] as [number, number] },
];
const toronto = { lat: 43.65, lon: -79.38 };
const vancouver = { lat: 49.28, lon: -123.12 };

describe('Now reads one shared agency clock (CIV-5794)', () => {
  it('Halifax at the centre: 7:22 PM there is Evening, not Toronto PM peak', () => {
    const at = new Date('2026-12-14T23:22:00Z');
    const zone = nowTimezone(agencies, { centreSlugs: ['halifax'], centre: { lat: 44.65, lon: -63.57 } });
    expect(zone).toBe('America/Halifax');
    expect(getNowPeriodForTimezone(zone, at)).toBe('evening');
    expect(getNowPeriodForTimezone('America/Toronto', at)).toBe('pmPeak');
  });

  it('a Toronto viewer looking at Vancouver at 8:30 PM Eastern reads Vancouver PM peak', () => {
    // 2026-12-15T01:30Z is 8:30 PM Monday in Toronto (EST, Evening) and 6:30 PM in Vancouver (PM peak).
    const at = new Date('2026-12-15T01:30:00Z');
    const zone = nowTimezone(agencies, { centreSlugs: ['translink'], inViewSlugs: ['translink'], centre: vancouver });
    expect(zone).toBe('America/Vancouver');
    expect(getNowPeriodForTimezone(zone, at)).toBe('pmPeak');
    expect(getNowPeriodForTimezone('America/Toronto', at)).toBe('evening');
  });

  it('the open agency wins over the centre, and opening another agency replaces it (never the last zone kept)', () => {
    expect(nowTimezone(agencies, { openSlug: 'ttc', centreSlugs: ['translink'], centre: vancouver })).toBe('America/Toronto');
    expect(nowTimezone(agencies, { openSlug: 'translink', centreSlugs: ['ttc'], centre: toronto })).toBe('America/Vancouver');
    // An open agency with no zone falls through to the centre, not to the viewer's clock.
    expect(nowTimezone(agencies, { openSlug: 'nozone', centreSlugs: ['halifax'], centre: toronto })).toBe('America/Halifax');
  });

  it('a centre between two time zones reads the nearer agency at the centre, not the viewer', () => {
    // Both agencies' areas hold the centre; the Toronto-side centre is nearer Toronto, the other nearer Winnipeg.
    expect(nowTimezone(agencies, { centreSlugs: ['ttc', 'winnipeg'], centre: { lat: 44.5, lon: -82 } })).toBe('America/Toronto');
    expect(nowTimezone(agencies, { centreSlugs: ['ttc', 'winnipeg'], centre: { lat: 49, lon: -95 } })).toBe('America/Winnipeg');
    // Agencies at the centre sharing one zone give it, as before.
    expect(nowTimezone(agencies, { centreSlugs: ['ttc', 'yrt'], centre: toronto })).toBe('America/Toronto');
  });

  it('with no agency at the centre, the nearest agency in view gives its zone', () => {
    expect(nowTimezone(agencies, { centreSlugs: [], inViewSlugs: ['ttc', 'translink'], centre: vancouver })).toBe('America/Vancouver');
    expect(nowTimezone(agencies, { centreSlugs: [], inViewSlugs: ['ttc', 'translink'], centre: toronto })).toBe('America/Toronto');
  });

  it('no agency open, at the centre or in view: no zone, so Now is greyed out and draws all periods, never the viewer hour', () => {
    expect(nowTimezone(agencies, { centreSlugs: [], inViewSlugs: [], centre: toronto })).toBeNull();
    expect(nowTimezone(agencies, { centreSlugs: ['nozone'], inViewSlugs: [], centre: toronto })).toBeNull();
    expect(nowPeriodOrAll(NOW_PERIOD, null, 'evening')).toBe('all');
    expect(nowPeriodOrAll(NOW_PERIOD, 'America/Toronto', 'evening')).toBe('evening');
    expect(nowPeriodOrAll('midday', null, 'midday')).toBe('midday');
  });

  it('the map, Compare side B and History all read the shared clock (no frozen first-opened zone, no zone-less Now)', () => {
    const filters = readFileSync(join(import.meta.dirname, '..', '..', 'apps', 'intervalView', 'useMapFilters.ts'), 'utf8');
    expect(filters).toMatch(/nowPeriodOrAll\(periodSetting, nowTimezone, clockPeriod\)/);
    expect(filters).not.toMatch(/initialSlug/);
    const compare = readFileSync(join(import.meta.dirname, '..', '..', 'apps', 'intervalView', 'useCompareMode.ts'), 'utf8');
    expect(compare).toMatch(/useNowPeriod\(periodBSetting, nowTimezone\)/);
    const app = readFileSync(join(import.meta.dirname, '..', '..', 'App.tsx'), 'utf8');
    expect(app).toMatch(/useNowPeriod\(historySetting, historyNowTimezone\)/);
    expect(app).toMatch(/onNowTimezoneChange=\{setHistoryNowTimezone\}/);
    const interval = readFileSync(join(import.meta.dirname, '..', '..', 'apps', 'Interval.tsx'), 'utf8');
    expect(interval).toMatch(/setViewTimezone\(nowTimezone\(agencies,/);
    expect(interval).toMatch(/nowOpenSlug/);
    const chips = readFileSync(join(import.meta.dirname, '..', '..', 'components', 'Interval', 'FilterChips.tsx'), 'utf8');
    expect(chips).toMatch(/disabled: periodNow\?\.disabled/);
    const pickers = readFileSync(join(import.meta.dirname, '..', '..', 'components', 'Interval', 'pickers.tsx'), 'utf8');
    expect(pickers).toMatch(/disabled=\{isNow \? !!now\?\.disabled/);
  });
});
