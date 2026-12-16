// CIV-5473 (Ryan picked the sparkline that builds through the day from real trips, and one table only): a Live card never
// draws scheduled service as if it were live.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LiveTripsTodayChart, { hourRangesText } from '../components/LiveTripsTodayChart';
import { LIVE_CARD_TEXT } from '../../../../shared/liveWording';

const read = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

describe("the Live card's chart (CIV-5473)", () => {
  it('draws one bar for each hour with trips made, in one grey, named as live', () => {
    const { container } = render(<LiveTripsTodayChart day={{ trips: { 6: 4, 7: 8 }, notRecorded: [] }} />);
    expect(container.textContent).toContain(LIVE_CARD_TEXT.tripsTitle);
    expect(container.textContent).toContain(LIVE_CARD_TEXT.soFar);
    const titles = [...container.querySelectorAll('[title]')].map(e => e.getAttribute('title'));
    expect(titles).toContain('6 AM: 4 trips');
    expect(titles).toContain('7 AM: 8 trips');
    expect(titles.filter(t => /trip/.test(t!) && /\d:|AM:|PM:/.test(t!))).toHaveLength(2);
    expect(container.innerHTML).toContain('var(--text-muted)');
  });
  it('names an hour it has too few recordings for, and draws no bar there', () => {
    const { container } = render(<LiveTripsTodayChart day={{ trips: { 6: 1, 7: 8 }, notRecorded: [6] }} />);
    expect(container.textContent).toContain('Not recorded: 6–7 AM.');
    expect(container.querySelector('[title="6 AM: 1 trip"]')).toBeNull();
  });
  it('draws nothing while the count is unknown, never the schedule', () => {
    expect(render(<LiveTripsTodayChart day={null} />).container.innerHTML).toBe('');
  });
  it('joins hours that follow each other', () => {
    expect(hourRangesText([6, 7, 8, 11])).toBe('6–9 AM and 11 AM–12 PM');
  });
});

describe('a Live card never draws scheduled service as live (guard, CIV-5473)', () => {
  it('the one Live card always hands the map card its own chart, so the schedule chart cannot show', () => {
    const card = read('src/apps/live/components/LiveRouteCardView.tsx');
    expect(card).toMatch(/chart=\{<LiveTripsTodayChart /);
    expect(card).not.toMatch(/HeadwaySparkline|CountSparkline/);
    expect(read('src/components/Interval/panels/RouteCardHeadway.tsx')).toMatch(/\{chart !== undefined \? chart : !nightView && \(\(\) => \{/);
  });
  it('the chart takes its counts from the recordings alone', () => {
    for (const f of ['src/apps/live/components/LiveTripsTodayChart.tsx', 'src/hooks/useLiveTripsToday.ts', 'shared/liveTripsToday.ts', 'local-api/live-trips-today.ts']) {
      expect(read(f), f).not.toMatch(/headwayByHour|byHourSchedule|scheduledRows|routeCardDirectionGroups|stop_times/i);
    }
  });
  it('a row without live vehicles reads as scheduled, not as a live figure', () => {
    expect(read('src/components/Interval/panels/RouteCardHeadway.tsx'))
      .toContain('if (!live || claimedLive.has(live.key)) return { props: liveOrScheduleProps(null, schedule), below: null };');
  });
  it("Studio's Live card keeps one recorded table", () => {
    const studio = read('src/apps/studio/Live.tsx');
    expect(studio).not.toMatch(/week-weekdays|week-late|'problems'|StudioWeekTrend/);
  });
});
