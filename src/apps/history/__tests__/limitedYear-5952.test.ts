// CIV-5952 (Ryan, 2026-12-15): a year whose reading is limited shows the shared "limited" badge on the route
// card, never a blank row and never another period's number (Spokane 124 in 2025).
import { describe, expect, it } from 'vitest';
import { LIMITED_SERVICE_LABEL } from '../../../../shared/noticeCopy';
import { historyRowBadgeLabel } from '../historySnapshots';
import type { RouteSnapshot } from '../types';

const snap = (v2: Record<string, unknown>, extra: Record<string, unknown> = {}): RouteSnapshot =>
  ({ label: 'Sep 2025', year: 2025, weekdayHeadwayMin: null, ...extra, v2 }) as unknown as RouteSnapshot;

describe('a limited year badges "limited" on the History route card (CIV-5952)', () => {
  it('Spokane 124 shape: rep.lim with no period figures badges limited in the chosen period', () => {
    const s = snap({ refDate: '20250905', rep: { lim: true }, flag: 'limited' });
    expect(historyRowBadgeLabel(s, 'midday', 'Weekday', 3)).toBe(LIMITED_SERVICE_LABEL);
    expect(historyRowBadgeLabel(s, 'amPeak', 'Weekday', null)).toBe('limited');
  });

  it('a period figure on a limited reading shows its figure, not the badge', () => {
    const s = snap({ refDate: '20250905', rep: { lim: true, p: { amPeak: 45 } } }, { headwayByPeriod: { amPeak: 45 } });
    expect(historyRowBadgeLabel(s, 'amPeak', 'Weekday', 3)).toBeNull();
    expect(historyRowBadgeLabel(s, 'midday', 'Weekday', 3)).toBe('limited');
  });

  it('a recorded no-trip period keeps the no-trips badge, over limited', () => {
    const s = snap({ refDate: '20250905', rep: { lim: true } }, { noTripPeriods: ['midday'] });
    expect(historyRowBadgeLabel(s, 'midday', 'Weekday', 3)).toBe('No midday buses');
  });

  it('a plain reading with a figure, and a blank period on one, badge nothing', () => {
    const s = snap({ refDate: '20250905', rep: { h: 24, p: { midday: 24 } } }, { headwayByPeriod: { midday: 24 } });
    expect(historyRowBadgeLabel(s, 'midday', 'Weekday', 3)).toBeNull();
    expect(historyRowBadgeLabel(s, 'evening', 'Weekday', 3)).toBeNull();
  });
});
