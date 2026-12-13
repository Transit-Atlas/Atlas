import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { studioBeforeAfterFile, type StudioComparisonInput } from '../../shared/studioBeforeAfter';
import { StudioRouteTable, longestNote, routeFigureRows } from '../apps/studio/StudioRouteTable';
import { STUDIO_CHANGES_TEXT } from '../../shared/studioWording';
import { headwayAmount } from '../../shared/headwayText';

// CIV-5240 (Ryan, 2026-12-12, picked 1): a small "longest N min" line under each time of day's figure in Studio's route
// table, from the comparison file's `longest` (the route's longest scheduled wait between two trips that period).
const day = (headway: Record<string, number>, longest?: Record<string, number>) =>
  ({ headway, trips: 40, first: 360, last: 1380, runMinutes: { 0: 30 }, ...(longest ? { longest } : {}) });
const CMP: StudioComparisonInput = {
  slug: 'yrt', before: { file: 'b.zip', date: '2026-09-07' }, after: { file: 'a.zip', date: '2026-12-07' },
  comparedDays: ['Weekday'], notRead: {}, added: [], removed: [],
  changed: [{ route: '85', longName: 'Rutherford', days: { Weekday: { before: day({ midday: 30 }), after: day({ midday: 42 }, { midday: 51 }) } } }],
  unchanged: [],
};

describe('Studio route table: longest wait under the figure (CIV-5240)', () => {
  const change = studioBeforeAfterFile(CMP).changes[0];

  it('the comparison file keeps `longest`, and leaves it out where there is none', () => {
    expect(change.after?.longest).toEqual({ midday: 51 });
    expect(change.before && 'longest' in change.before).toBe(false);
  });

  it('the midday row carries the note on the side that has one, and the figures stay as they were', () => {
    const midday = routeFigureRows(change).find(r => r.key === 'midday')!;
    expect(midday.afterNote).toBe(STUDIO_CHANGES_TEXT.longest(headwayAmount(51)));
    expect(midday.beforeNote).toBeNull();
    expect(longestNote(change.after, 'amPeak')).toBeNull();
  });

  it('shows "longest 51 min" under the figure', () => {
    const { container } = render(<StudioRouteTable change={change} beforeDate="2026-09-07" afterDate="2026-12-07" period="midday" />);
    expect(container.textContent).toContain(STUDIO_CHANGES_TEXT.longest(headwayAmount(51)));
    expect(STUDIO_CHANGES_TEXT.longest(headwayAmount(51))).toBe('longest 51 min');
  });
});
