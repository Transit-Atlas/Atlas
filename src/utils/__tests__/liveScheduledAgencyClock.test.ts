import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { localDow, localHour } from '../../../shared/liveAgencyConfig';
import { liveAgencyDayHour, liveCardModelNow, liveScheduledRows, liveScheduledRowsNow } from '../../../shared/liveScheduledHeadway';
import { periodKeyForHour } from '../../../shared/config';
import ttc29json from './fixtures/ttc-29-weekday.json';

const ttc29 = ttc29json as unknown as GeoJSON.FeatureCollection;

// #2055 (CIV-3656): Live's scheduled gap reads the agency's clock, not the viewer's.
describe('Live scheduled gap on the agency\'s clock (#2055)', () => {
  const tz = process.env.TZ;
  afterEach(() => { process.env.TZ = tz; });

  describe('a viewer in Vancouver looking at TTC', () => {
    beforeEach(() => { process.env.TZ = 'America/Vancouver'; });
    // Tuesday 1 December 2026, 9:30 AM in Toronto (Midday): 7:30 AM in Vancouver (AM peak; BC keeps daylight time).
    const at = new Date('2026-12-01T14:30:00Z');

    it('reads Toronto\'s hour and day, not the viewer\'s', () => {
      const viewerHour = localHour(at.getTime(), 'America/Vancouver');
      expect(viewerHour).toBe(7);
      expect(liveAgencyDayHour('ttc', at)).toEqual({ day: 'Weekday', hour: 9 });
      expect(periodKeyForHour(liveAgencyDayHour('ttc', at).hour)).not.toBe(periodKeyForHour(viewerHour));
    });

    it('shows the Midday rows, as a rider in Toronto sees them', () => {
      const midday = periodKeyForHour(9)!;
      const want = liveScheduledRows(ttc29, 'ttc::29', 'Weekday', midday, 1);
      expect(want.length).toBeGreaterThan(0);
      expect(liveScheduledRowsNow(ttc29, [], 'ttc', '29', { directionId: 1, label: '' }, at)).toEqual(want);
      expect(liveCardModelNow(ttc29, [], 'ttc', '29', at)?.groups.length).toBeGreaterThan(0);
    });
  });

  describe('a viewer in Tokyo near Toronto\'s midnight', () => {
    beforeEach(() => { process.env.TZ = 'Asia/Tokyo'; });
    // Saturday 5 December 2026, 11:30 PM in Toronto: already Sunday 1:30 PM in Tokyo.
    const at = new Date('2026-12-06T04:30:00Z');

    it('keeps Toronto\'s day type', () => {
      expect(localDow(at.getTime(), 'Asia/Tokyo')).toBe(0);
      expect(liveAgencyDayHour('ttc', at)).toEqual({ day: 'Saturday', hour: 23 });
    });
  });

  it('reads before 6 AM as the previous day\'s service, as the MCP does (#2061)', () => {
    // 1:30 AM Saturday 5 December in Toronto is Friday night's (Weekday) late service.
    expect(liveAgencyDayHour('ttc', new Date('2026-12-05T06:30:00Z'))).toEqual({ day: 'Weekday', hour: 1 });
    // 1:30 AM Monday is Sunday's; 5:59 AM Sunday is still Saturday's.
    expect(liveAgencyDayHour('ttc', new Date('2026-12-07T06:30:00Z')).day).toBe('Sunday');
    expect(liveAgencyDayHour('ttc', new Date('2026-12-06T10:59:00Z')).day).toBe('Saturday');
    // 6 AM starts the new day.
    expect(liveAgencyDayHour('ttc', new Date('2026-12-05T11:00:00Z'))).toEqual({ day: 'Saturday', hour: 6 });
    const late = periodKeyForHour(1)!;
    expect(liveScheduledRowsNow(ttc29, [], 'ttc', '29', { directionId: 1, label: '' }, new Date('2026-12-05T06:30:00Z')))
      .toEqual(liveScheduledRows(ttc29, 'ttc::29', 'Weekday', late, 1));
  });

  it('never reads the viewer\'s clock in the Live scheduled helpers', () => {
    // The runtime's zone can't be switched reliably inside a test worker, so guard the source too.
    const src = readFileSync(new URL('../../../shared/liveScheduledHeadway.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/getHours\(|getNowDay\(|getDay\(/);
  });

  it('reads each agency\'s own zone (SFMTA, Halifax)', () => {
    const at = new Date('2026-12-01T13:30:00Z');
    expect(liveAgencyDayHour('sfmta', at).hour).toBe(5);
    expect(liveAgencyDayHour('halifax', at).hour).toBe(9);
  });
});
