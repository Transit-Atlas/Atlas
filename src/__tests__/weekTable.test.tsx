import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WeekTable } from '../apps/live/components/WeekTable';
import { kpiTiles } from '../utils/liveKpi';
import type { LiveV3 } from '../../shared/liveDashboard';

const dates = ['2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11'];
const wk = (o: object) => ({ days: 4, dates, healthyDates: dates, late: { share: 0.07, n: 900 }, tripTime: { n: 40, scheduledMin: 30, typicalMin: 31.2, overMin: 1 }, extraWait: { minutes: 1.2, gaps: 500 }, bunching: { share: 0.3, gaps: 600, bunched: 0.2, gapped: 0.1 }, delivered: { share: 0.998, seen: 998, notSeen: 2, unknown: 0 }, ...o });
const weekly: NonNullable<LiveV3['weekly']> = { minHealthyDays: 3, health: [], comparable: true,
  thisWeek: wk({ late: { share: 0.12, n: 900 }, bunching: { share: 0.215, gaps: 600, bunched: 0.135, gapped: 0.08 } }), lastWeek: wk({}) };
const spread = { late: [0.01, 0.2, 0.1], tripTime: [20, 40, 30], extraWait: [0.1, 2, 1], bunching: [0.1, 0.5, 0.3], delivered: [0.9, 1, 0.95] };

describe('WeekTable', () => {
  const tiles = kpiTiles(weekly, spread);
  const view = () => render(<WeekTable tiles={tiles} scope="TTC" notes={['more than 5½ min late']} caption="Grey = within normal day-to-day change" captionTitle="rule" excluding="Excluding Oct 11 and Oct 4" excludingTitle="Oct 4 and 11 left out because of gaps in the recordings those days" />);

  it('is a real table: measures as row headers, This week and Last week as column headers', () => {
    view();
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Measure', 'Last week', 'This week']);
    // The scope and the days left out sit top right beside the title, as on the late-by-hour chart (Ryan, 2026-11-27).
    // CIV-5473: the note shows the reason (excludingTitle) where a caller passes it.
    expect(screen.getByTestId('section-notes').textContent).toBe('TTC·Oct 4 and 11 left out because of gaps in the recordings those days');
    // CIV-5554 (Ryan: "4 different notices"): every measure is a row (supersedes CIV-5471's "Same as last week" line).
    expect(within(table).getAllByRole('rowheader').map(h => h.textContent)).toEqual(['Late', 'Trip time', 'Extra wait', 'Bunching', 'Service delivered']);
  });
  it('puts this week and last week in their own columns, bunching in two parts that add up to the total', () => {
    view();
    const row = (name: string) => within(screen.getByRole('row', { name: new RegExp(`^${name}`) })).getAllByRole('cell').map(c => c.textContent);
    expect(row('Late')).toEqual(['7%', '▲12%']);
    expect(row('Bunching')).toEqual(['20% · 10%', '▼14% · 8%']); // 21.5% rounds to 22%: 14 + 8; it fell from 30%
  });
  it('shows the arrow only where the rounded values differ; equal values are rows with no arrow, never a sentence (CIV-5554)', () => {
    const { container } = view();
    expect(container.querySelectorAll('[data-tone]').length).toBe(2); // late and bunching moved; the other three match
    expect(screen.getByRole('row', { name: /^Trip time/ })).toBeTruthy();
    expect(screen.queryByText(/^Same as last week: /)).toBeNull();
  });
  it('keeps the notes, the colour caption with its rule, and the days left out under the table', () => {
    view();
    expect(screen.getByText('more than 5½ min late')).toBeTruthy();
    // Copies item 8: the caption's rule shows at once from its own box (HintLabel), never as a browser title.
    const caption = screen.getByText('Grey = within normal day-to-day change');
    expect(caption.closest('p')!.getAttribute('title')).toBeNull();
    fireEvent.focus(screen.getByRole('button', { name: /Grey = within normal day-to-day change/ }));
    expect(screen.getByRole('tooltip').textContent).toBe('rule');
    // CIV-5473: the reason is shown in words, once, not "Excluding …" with a hover.
    expect(screen.getAllByText(/left out because of gaps in the recordings those days/)).toHaveLength(1);
    expect(screen.queryByText(/Excluding/)).toBeNull();
  });
});

describe('one arrow rule for all five rows', () => {
  it('an arrow wherever the rounded displayed values differ (grey unless the change beats the noise), none where they match, bunching compared by its total', () => {
    const week = (o: object) => wk(o);
    const w: NonNullable<LiveV3['weekly']> = { minHealthyDays: 3, health: [], comparable: true,
      thisWeek: week({ late: { share: 0.074, n: 900 }, tripTime: { n: 40, scheduledMin: 30, typicalMin: 31.4, overMin: 1 }, extraWait: { minutes: 1.24, gaps: 500 }, bunching: { share: 0.214, gaps: 600, bunched: 0.14, gapped: 0.074 }, delivered: { share: 0.998, seen: 998, notSeen: 2, unknown: 0 } }),
      lastWeek: week({ late: { share: 0.07, n: 900 }, tripTime: { n: 40, scheduledMin: 30, typicalMin: 32.2, overMin: 2 }, extraWait: { minutes: 1.2, gaps: 500 }, bunching: { share: 0.21, gaps: 600, bunched: 0.12, gapped: 0.09 }, delivered: { share: 0.999, seen: 999, notSeen: 1, unknown: 0 } }) };
    const noisy = { late: [0.01, 0.2, 0.1], tripTime: [20, 40, 30], extraWait: [0.1, 2, 1], bunching: [0.1, 0.5, 0.3], delivered: [0.9, 1, 0.95] };
    render(<WeekTable tiles={kpiTiles(w, noisy)} />);
    const arrows = Object.fromEntries(screen.getAllByRole('row').slice(1).map(r => [r.querySelector('th')!.textContent, r.querySelector('[data-tone]')?.textContent ?? '']));
    // Late 7% and 7%, Extra wait 1.2 and 1.2 and Bunching 21% (14% · 7% against 12% · 9%: the same total) show no arrow; Run time 31 against 32 and Delivered 99.8 against 99.9 always do.
    // CIV-5554: every measure is a row; Late, Extra wait and Bunching (its total matches) show no arrow.
    expect(arrows).toEqual({ Late: '', 'Trip time': '▼', 'Extra wait': '', Bunching: '', 'Service delivered': '▼' });
    // None of them beats the day-to-day spread here, so every arrow is grey.
    expect([...document.querySelectorAll('[data-tone]')].every(a => a.getAttribute('data-tone') === 'same')).toBe(true);
  });
});


// CIV-5993 (Ryan: "these numbers dont look alighned properly height wise"): a measure and its two figures are one row on one
// baseline, in Studio's narrow card too; CIV-5554's overflow rule stays: the figures never wrap, the name does.
describe.each([false, true])('WeekTable rows, narrow=%s (CIV-5993)', narrow => {
  it('puts each name and both its figures in one row, on one baseline', () => {
    render(<WeekTable tiles={kpiTiles(weekly, spread)} narrow={narrow} />);
    const table = screen.getByRole('table');
    expect(table.querySelector('th[scope="colgroup"]')).toBeNull();
    const rows = [...table.querySelectorAll('tbody tr')];
    expect(rows.map(r => r.querySelector('th')?.textContent)).toEqual(['Late', 'Trip time', 'Extra wait', 'Bunching', 'Service delivered']);
    for (const r of rows) {
      const cells = [...r.children];
      expect(cells).toHaveLength(3);
      for (const c of cells) expect(c.className).toMatch(/\balign-baseline\b/);
      expect(cells[0].className).toMatch(/whitespace-normal/);
      for (const c of cells.slice(1)) {
        expect(c.className).toMatch(/whitespace-nowrap/);
        expect(c.textContent).not.toBe('');
      }
    }
  });
});
