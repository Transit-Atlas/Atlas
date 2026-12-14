import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import StudioNotSeenByHour, { notSeenByHourRows } from '../StudioNotSeenByHour';
import { NOT_SEEN_BY_HOUR_TEXT } from '../../../../shared/liveWording';
import type { LiveV3 } from '../../../../shared/liveDashboard';

// CIV-5242 (Ryan picked 1): Studio shows the week's unseen trips by start hour, for the direction shown, from the route
// file's delivered.byHourDirection (the same cells the MCP's route_reliability gives).
const week = (cells: { hour: number; directionId: number; seen: number; notSeen: number }[] | undefined) =>
  ({ delivered: { share: 0.9, seen: 0, notSeen: 0, unknown: 0, ...(cells ? { byHourDirection: cells } : {}) } });
const v3 = (now: Parameters<typeof week>[0], last: Parameters<typeof week>[0] = []) =>
  ({ weekly: { thisWeek: week(now), lastWeek: week(last) } }) as unknown as LiveV3;

describe('Studio: trips not seen, by hour (CIV-5242)', () => {
  it('keeps the direction shown, every hour with trips in either week, in clock order', () => {
    const rows = notSeenByHourRows(v3([{ hour: 17, directionId: 0, seen: 40, notSeen: 5 }, { hour: 7, directionId: 0, seen: 30, notSeen: 0 }, { hour: 7, directionId: 1, seen: 9, notSeen: 9 }], [{ hour: 22, directionId: 0, seen: 10, notSeen: 1 }]), 'all', 0)!;
    expect(rows.map(r => r.hour)).toEqual([7, 17, 22]);
    expect(rows[1].now).toEqual({ seen: 40, notSeen: 5 });
    expect(rows[2].now).toBeUndefined();
  });
  it('shows nothing for a file without the split', () => {
    expect(notSeenByHourRows(v3(undefined), 'all', 0)).toBeNull();
    expect(renderToStaticMarkup(<StudioNotSeenByHour v3={v3(undefined)} band="all" dir={0} />)).toBe('');
  });
  it('writes each cell as not seen of the hour\'s trips, in the shared words', () => {
    const html = renderToStaticMarkup(<StudioNotSeenByHour v3={v3([{ hour: 17, directionId: 0, seen: 40, notSeen: 5 }])} band="all" dir={0} />);
    expect(html).toContain(NOT_SEEN_BY_HOUR_TEXT.title);
    expect(html).toContain(NOT_SEEN_BY_HOUR_TEXT.cell(5, 45));
    expect(html).toContain('5 PM');
    // Only the not-seen definition's own "Not a count of cancellations"; never a trip called cancelled, missed or not run.
    expect(html.replace('Not a count of cancellations', '')).not.toMatch(/cancel|missed|didn.t run/i);
  });
});

// CIV-5472 follow-up (Ryan: "why is there a heading for a hidden chart", then "too"): with every trip seen, no section at all.
describe('Trips not seen with none missed (CIV-5472)', () => {
  it('renders nothing', () => {
    expect(renderToStaticMarkup(<StudioNotSeenByHour v3={v3([{ hour: 9, directionId: 0, seen: 10, notSeen: 0 }])} band="all" dir={0} />)).toBe('');
  });
});
