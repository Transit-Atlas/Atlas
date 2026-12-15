import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import StudioWeekTrend from '../StudioWeekTrend';
import { PanelBody } from '../../../components/ui/Panel';
import type { LiveV3 } from '../../../../shared/liveDashboard';

// CIV-5992 (Ryan's shot: the route panel's first columns cut off, "(scheduled 10 min)" at its edge): the week by week table had five
// columns that never wrapped, wider than the panel, so the panel scrolled sideways.
const week = (from: string, to: string) => ({ dates: [from, to], healthyDates: [from, to], bands: { all: { late: { share: 0.36 }, bunching: { share: 0.04, typicalGapMin: 10, scheduledGapMin: 10 }, delivered: { share: 1 } } } });
const v3 = { trend: [week('2026-11-30', '2026-12-06'), week('2026-12-07', '2026-12-13')] } as unknown as LiveV3;

describe("Studio's panels never scroll sideways (CIV-5992)", () => {
  it('a panel body only scrolls down', () => {
    const { container } = render(<PanelBody />);
    expect((container.firstChild as HTMLElement).className).toMatch(/overflow-x-hidden/);
  });
  it('the week by week table keeps three columns, its bunching and gap on a line that wraps', () => {
    render(<StudioWeekTrend v3={v3} band="all" />);
    const table = screen.getByRole('table');
    expect(table.querySelectorAll('thead th')).toHaveLength(3);
    const line = [...table.querySelectorAll('td[colspan="3"]')];
    expect(line).toHaveLength(2);
    expect(line[0].textContent).toBe('Bunching 4% · typical gap 10 min (scheduled 10 min)');
    expect(line[0].querySelector('[class*="whitespace-nowrap"]')).toBeNull();
    expect(line[0].className).not.toMatch(/whitespace-nowrap/);
  });
});
