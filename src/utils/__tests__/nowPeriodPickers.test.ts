import { describe, expect, it } from 'vitest';
import { encodeHistoryView, historyPeriodSetting, parseHistoryView } from '../historyViewUrl';
import { encodeCompareSideParams, parseCompareSideParams } from '../../../shared/shareUrlState';
import { NOW_PERIOD, periodWithin } from '../nowPeriod';
import { defaultCompareSide } from '../compareSides';
import { LIVE_BAND_KEYS, liveBandNow } from '../../apps/live/components/liveBandNow';
import { PERIOD_KEYS } from '../../hooks/useIntervalStats';
import { DAY_TYPES } from '../../../shared/dayTypes';

// CIV-4422 (Ryan, 2026-12-07: "default opens on now ... then in the url it says now ... if u change it then the url shared
// link reflects that"): History, Compare's side B and Live read and write Now the way the main map does.
const at = (h: number) => new Date(2026, 11, 7, h, 30);

describe('History Now (CIV-4422)', () => {
  it('opens on Now with no p or p=now, and on the period a link names', () => {
    expect(historyPeriodSetting('')).toBe(NOW_PERIOD);
    expect(historyPeriodSetting('?p=now')).toBe(NOW_PERIOD);
    expect(historyPeriodSetting('?p=evening')).toBe('evening');
    expect(parseHistoryView('?p=now', at(10), false).period).toBe(parseHistoryView('', at(10), false).period);
  });
  it('writes p=now while on Now and the period once one is picked', () => {
    const view = { period: 'midday' as const, maxHeadway: Infinity, day: 'Weekday' as const };
    expect(encodeHistoryView(view, false, true).p).toBe(NOW_PERIOD);
    expect(encodeHistoryView(view, false, false).p).toBe('midday');
  });
});

describe('Compare side B Now (CIV-4422)', () => {
  const options = { days: DAY_TYPES, periods: PERIOD_KEYS, allPeriod: 'midday' as const, fallbackHeadway: 60 };
  it('cp=now reads as Now and round-trips', () => {
    const side = parseCompareSideParams('?cday=Saturday&cp=now', options);
    expect(side?.followsNow).toBe(true);
    expect(encodeCompareSideParams(side).cp).toBe(NOW_PERIOD);
  });
  it('a picked period is written as itself', () => {
    const side = parseCompareSideParams('?cday=Saturday&cp=evening', options);
    expect(side?.followsNow).toBeUndefined();
    expect(encodeCompareSideParams(side).cp).toBe('evening');
  });
  it('B starts on Now when A is on Now', () => {
    expect(defaultCompareSide({ day: 'Weekday', period: 'midday', maxHeadway: 60, followsNow: true }).followsNow).toBe(true);
  });
});

describe('Now on pickers that list only some periods (CIV-4422)', () => {
  it('reads the period when listed, else the fallback', () => {
    expect(periodWithin('midday', ['amPeak', 'midday'], 'amPeak')).toBe('midday');
    expect(periodWithin('late', ['amPeak', 'midday'], 'amPeak')).toBe('amPeak');
  });
  it('Live: Now is the real period, Late and Overnight included (CIV-5478)', () => {
    expect(LIVE_BAND_KEYS).toContain('late');
    expect(LIVE_BAND_KEYS).toContain('overnight');
    expect(liveBandNow(null, at(23))).toBe('late');
    expect(liveBandNow(null, at(3))).toBe('overnight');
    expect(liveBandNow(null, at(12))).toBe('midday');
  });
});

describe('Time chip label (CIV-4422 critic)', () => {
  it('names Now and the period on Now, else reads Time', async () => {
    const { timeChipLabel } = await import('../../components/Interval/pickers');
    const { TIME_LABEL, nowPeriodChipLabel } = await import('../../../shared/noticeCopy');
    const { PERIOD_LABELS } = await import('../../hooks/useIntervalStats');
    expect(timeChipLabel(true, 'evening')).toBe(nowPeriodChipLabel(PERIOD_LABELS.evening));
    expect(timeChipLabel(false, 'evening')).toBe(TIME_LABEL);
    expect(timeChipLabel(true, 'all')).toBe(TIME_LABEL);
  });
});
