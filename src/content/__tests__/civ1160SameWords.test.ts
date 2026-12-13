import { describe, expect, it } from 'vitest';
import { shortDate } from '../../../shared/dateText';
import {
  BACK_TO_MAP_LABEL,
  COMPARE_B_PICKER_NOTE,
  DEFAULT_EXPORT_TITLE,
  FREQUENCY_LABEL,
  LIMITED_SERVICE_LABEL,
  noServiceInPeriodText,
  OTHER_REGION_LABEL,
  PRIVACY_SETTINGS_TITLE,
  RETRY_LABEL,
  SETTINGS_APPLY_TO_FREQUENCY_MAP,
  SHARED_STRETCH_LABEL,
} from '../../../shared/noticeCopy';
import { FREQUENCY_LABEL as SPARKLINE_FREQUENCY_LABEL } from '../../components/Interval/HeadwaySparkline';
import { capitalizeFirst } from '../../utils/headwayText';

// CIV-1160: these texts moved from components into noticeCopy with the same words. Each must equal the old literal.
describe('CIV-1160 shared copy keeps the same words', () => {
  it('labels', () => {
    expect(BACK_TO_MAP_LABEL).toBe('Map');
    expect(OTHER_REGION_LABEL).toBe('Other');
    expect(SHARED_STRETCH_LABEL).toBe('Shared stretch');
    expect(FREQUENCY_LABEL).toBe('Frequency');
    expect(SPARKLINE_FREQUENCY_LABEL).toBe('Frequency');
    expect(DEFAULT_EXPORT_TITLE).toBe('Transit map');
    expect(PRIVACY_SETTINGS_TITLE).toBe('Privacy and analytics');
    expect(RETRY_LABEL).toBe('Retry');
    expect(capitalizeFirst(LIMITED_SERVICE_LABEL)).toBe('Limited');
    expect(`A ${LIMITED_SERVICE_LABEL}`).toBe('A limited');
  });

  it('card sentences', () => {
    expect(noServiceInPeriodText('9 AM–3 PM').replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toBe('No trips from 9 AM–3 PM');
    expect(SETTINGS_APPLY_TO_FREQUENCY_MAP).toBe('These settings apply to the Frequency map.');
    expect(COMPARE_B_PICKER_NOTE).toBe('The frequency, day and time above are map A; pick map B here. Modes and agencies apply to both maps. Leave Compare from the More menu.');
  });

  it('shortDate matches the old SidebarControls formatter for 8-digit dates', () => {
    // The inline formatter SidebarControls had before CIV-1160.
    const oldFormatter = (exp: string) => {
      const y = exp.slice(0, 4);
      const m = exp.slice(4, 6);
      const d = exp.slice(6, 8);
      const date = new Date(Date.UTC(parseInt(y), parseInt(m) - 1, parseInt(d)));
      return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    };
    for (const exp of ['20261101', '20260101', '20261231', '20240229', '20250709']) {
      expect(shortDate(exp)).toBe(oldFormatter(exp));
    }
    expect(shortDate('20261101')).toBe('Nov 1, 2026');
  });
});
