import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HeadwaySparkline, sparklineBarHeight, slowerDirectionKey, tripsPerHourAxisTicks, FREQUENCY_LABEL } from '../HeadwaySparkline';
import { SPARKLINE_HOURS } from '../../../../shared/config';

describe('HeadwaySparkline', () => {
  // CIV-4882 (Strategy, 2026-12-09): an hour with trips but no gap figure is never blank: the smallest bar, in the no-tier grey,
  // titled with its trip count. An hour with no trips stays blank; an hour with a figure keeps its own bar.
  it('draws a grey "n trips" bar for an hour with trips but no figure, and nothing for 0 trips (CIV-4882)', () => {
    const { container } = render(
      <HeadwaySparkline byHour={{ 7: 30, 8: null, 9: null }} tripsByHour={{ 8: 2, 9: 0 }} period="all" onPeriodChange={() => {}} />,
    );
    const only = screen.getAllByTestId('sparkline-trips-only');
    expect(only).toHaveLength(1);
    expect(only[0]).toHaveAttribute('aria-label', '2 trips');
    expect(only[0].style.height).toBe(`${sparklineBarHeight(1, 1, 3)}px`);
    expect(container.querySelectorAll('[title="2 trips"]')).toHaveLength(1);
  });

  it('every hour with trips keeps its colour outside the selected period, faded; none goes grey (CIV-497)', () => {
    const { container } = render(
      <HeadwaySparkline byHour={{ 7: 10, 12: 20, 20: 30 }} period="midday" onPeriodChange={() => {}} />,
    );
    const bars = [...container.querySelectorAll('.rounded-full')].filter(el => (el as HTMLElement).style.background && (el as HTMLElement).style.height);
    expect(bars).toHaveLength(3);
    for (const bar of bars) expect((bar as HTMLElement).style.background).not.toContain('--border-primary');
    const faded = bars.filter(bar => bar.className.includes('opacity-40'));
    expect(faded).toHaveLength(2);
  });

  it('keeps the band behind the selected period with nothing hovered, and none for All day (CIV-933)', () => {
    const { container, rerender } = render(
      <HeadwaySparkline byHour={{ 12: 20, 18: 25 }} period="midday" onPeriodChange={() => {}} />,
    );
    expect(screen.getAllByTestId('sparkline-hover-band').length).toBeGreaterThan(0);
    const area = container.querySelector('.cursor-pointer') as HTMLElement;
    area.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 48, right: 240, bottom: 48, x: 0, y: 0, toJSON: () => ({}) });
    const before = screen.getAllByTestId('sparkline-hover-band')[0].style.left;
    fireEvent.mouseMove(area, { clientX: 2 });
    expect(screen.getAllByTestId('sparkline-hover-band')[0].style.left).not.toBe(before);
    fireEvent.mouseLeave(area);
    expect(screen.getAllByTestId('sparkline-hover-band')[0].style.left).toBe(before);
    rerender(<HeadwaySparkline byHour={{ 12: 20, 18: 25 }} period="all" onPeriodChange={() => {}} />);
    expect(screen.queryAllByTestId('sparkline-hover-band')).toHaveLength(0);
  });

  it('clicking the chosen period again keeps it; there is no All day to go back to (CIV-239)', () => {
    const calls: string[] = [];
    const { container } = render(
      <HeadwaySparkline byHour={{ 7: 10, 12: 20, 18: 25 }} period="midday" onPeriodChange={p => calls.push(p)} />,
    );
    const area = container.querySelector('.cursor-pointer') as HTMLElement;
    area.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 48, right: 240, bottom: 48, x: 0, y: 0, toJSON: () => ({}) });
    const x = (hour: number) => ((SPARKLINE_HOURS as readonly number[]).indexOf(hour) + 0.5) * (240 / SPARKLINE_HOURS.length);
    fireEvent.click(area, { clientX: x(12) });
    expect(calls).toEqual([]);
    fireEvent.click(area, { clientX: x(7) });
    expect(calls).toEqual(['amPeak']);
  });

  it('draws no band for a selected period with no bars (a night route at midday)', () => {
    render(<HeadwaySparkline byHour={{ 26: 30, 27: 30 }} period="midday" onPeriodChange={() => {}} />);
    expect(screen.queryAllByTestId('sparkline-hover-band')).toHaveLength(0);
  });

  it('starts the hover highlight below the period label row, so the label sits above it', () => {
    const { container } = render(
      <HeadwaySparkline byHour={{ 12: 20, 18: 25 }} period="midday" onPeriodChange={() => {}} allowExpand />,
    );
    const area = container.querySelector('.cursor-pointer') as HTMLElement;
    area.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 48, right: 240, bottom: 48, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(area, { clientX: 120 });
    const bands = screen.getAllByTestId('sparkline-hover-band');
    expect(bands.length).toBeGreaterThan(0);
    for (const band of bands) {
      expect(band).toHaveClass('top-5');
      expect(band).not.toHaveClass('inset-y-0');
    }
  });

  it('draws the full-day period bands unnamed, right under the title, with the hover band over the bars (CIV-1094)', () => {
    const { container } = render(
      <HeadwaySparkline byHour={{ 6: 30, 12: 20, 18: 25, 21: 20, 24: 45 }} period="all" onPeriodChange={() => {}} expanded />,
    );
    const area = container.querySelector('.cursor-pointer') as HTMLElement;
    expect(area).toHaveClass('pt-1');
    const bands = screen.getByTestId('full-day-period-bands');
    expect(bands).toHaveClass('top-1', 'bottom-0');
    expect(bands.children).toHaveLength(6);
    expect(bands).toHaveTextContent('');
    area.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 48, right: 240, bottom: 48, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(area, { clientX: ((SPARKLINE_HOURS.indexOf(12) + 0.5) / SPARKLINE_HOURS.length) * 240 });
    for (const band of screen.getAllByTestId('sparkline-hover-band')) expect(band).toHaveClass('top-1', 'bottom-0');
    // The full-day view names the period on each chart's title line instead.
    expect(screen.queryByTestId('hovered-period-name')).toBeNull();
  });

  it('keeps the active period label clear of the expand control', () => {
    render(
      <HeadwaySparkline
        byHour={{ 12: 20, 18: 25 }}
        period="midday"
        onPeriodChange={() => {}}
        allowExpand
      />,
    );

    expect(screen.getByText('Midday')).toHaveClass('right-7');
  });

  it('opens the beta full-day schedule view with all periods', () => {
    render(
      <HeadwaySparkline
        byHour={{ 6: 30, 12: 20, 18: 25, 24: 45 }}
        period="midday"
        onPeriodChange={() => {}}
        allowExpand
        title="Route 14 — Lakeshore"
        directionOptions={[
          { key: 'southbound', label: 'Southbound', byHour: { 6: 30, 12: 20, 18: 25, 24: 45 } },
          { key: 'northbound', label: 'Northbound', byHour: { 6: 30, 12: 20, 18: 25, 24: 45 } },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));

    const dialog = screen.getByRole('dialog', { name: 'Route 14 — Lakeshore full-day schedule' });
    expect(dialog).toBeInTheDocument();
    // Plain bands on every chart, no period names until an hour is hovered (Ryan, CIV-1094).
    expect(within(dialog).getAllByTestId('full-day-period-bands')).toHaveLength(2);
    expect(within(dialog).queryByTestId('hovered-period-name')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'All directions' })).not.toBeInTheDocument();
    // Two directions show at once, so there is no toggle; each is named above its charts.
    expect(within(dialog).queryByRole('group', { name: 'Schedule direction' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Southbound')).toBeInTheDocument();
    expect(within(dialog).getByText('Northbound')).toBeInTheDocument();
    expect(within(dialog).getAllByTestId('full-day-direction')).toHaveLength(2);
    // Each direction's frequency chart is titled right above it; with no trip times, there is no trip time chart.
    for (const heading of within(dialog).getAllByTestId('full-day-frequency-heading')) expect(heading).toHaveTextContent(FREQUENCY_LABEL);
    expect(within(dialog).getAllByTestId('full-day-frequency-heading')).toHaveLength(2);
    expect(within(dialog).queryByTestId('full-day-trip-time-heading')).toBeNull();
    expect(within(dialog).queryByText(/Hover over an hour/)).toBeNull();
  });

  it('closes the full-day schedule view', () => {
    render(
      <HeadwaySparkline
        byHour={{ 12: 20, 18: 25 }}
        onPeriodChange={() => {}}
        allowExpand
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close schedule' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('sparklineBarHeight', () => {
    const H = 150;
    const maxFreq = 1 / 23;

    it('draws a 35-minute hour proportionally, not as a stub, beside a 23-minute peak', () => {
      expect(sparklineBarHeight(23, maxFreq, H)).toBe(150);
      expect(sparklineBarHeight(35, maxFreq, H)).toBe(Math.round(150 * 23 / 35));
      expect(sparklineBarHeight(35, maxFreq, H)).toBeGreaterThan(90);
    });

    it('is monotonic: more frequent hours are never shorter', () => {
      const headways = [5, 8, 10, 12, 15, 20, 23, 30, 35, 45, 60, 90, 120];
      const freq = 1 / 5;
      const heights = headways.map(h => sparklineBarHeight(h, freq, H));
      for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeLessThanOrEqual(heights[i - 1]);
      expect(heights[0]).toBe(H);
    });

    it('keeps any hour with service visible and draws nothing without service', () => {
      expect(sparklineBarHeight(240, 1 / 5, 28)).toBeGreaterThan(0);
      expect(sparklineBarHeight(null, 1 / 5, 28)).toBe(0);
      expect(sparklineBarHeight(undefined, 1 / 5, 28)).toBe(0);
    });

    it('draws every bar full height when all hours share one headway', () => {
      expect(sparklineBarHeight(20, 1 / 20, 28)).toBe(28);
    });
  });

  it('prints no numbers on the bars in the full-day view', () => {
    render(
      <HeadwaySparkline
        byHour={{ 6: 35, 9: 23, 14: 40 }}
        onPeriodChange={() => {}}
        allowExpand
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryAllByTestId('sparkline-headway-label')).toHaveLength(0);
    // No floating browser tooltips in the full-day view; the fixed readout under the charts replaces them.
    expect(dialog.querySelectorAll('[title]:not([aria-label])')).toHaveLength(0);
    expect(within(dialog).queryByTestId('sparkline-legend')).toBeNull();
  });

  it('switches the full-day chart to the picked direction when there are more than two', () => {
    render(
      <HeadwaySparkline
        byHour={{ 6: 20, 9: 15 }}
        onPeriodChange={() => {}}
        allowExpand
        directionOptions={[
          { key: 'east', label: 'Eastbound', byHour: { 6: 20, 9: 15 } },
          { key: 'west', label: 'Westbound', byHour: { 6: 40, 9: 30 } },
          { key: 'loop', label: 'Loop', byHour: { 6: 25, 9: 25 } },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    const labels = () => {
      const chart = dialog.querySelector('.relative.z-10.flex')!.parentElement!;
      chart.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 100, right: 240, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
      return [6, 9].map(hour => {
        fireEvent.mouseMove(chart, { clientX: ((SPARKLINE_HOURS.indexOf(hour) + 0.5) / SPARKLINE_HOURS.length) * 240 });
        return dialog.querySelector('[aria-live="polite"]')!.textContent;
      });
    };
    // Opens on the slower direction.
    expect(within(dialog).getByRole('button', { name: 'Westbound' })).toHaveAttribute('aria-pressed', 'true');
    expect(labels()).toEqual([expect.stringContaining('every 40 min'), expect.stringContaining('every 30 min')]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Eastbound' }));
    expect(within(dialog).getByRole('button', { name: 'Eastbound' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByRole('button', { name: 'Westbound' })).toHaveAttribute('aria-pressed', 'false');
    expect(labels()).toEqual([expect.stringContaining('every 20 min'), expect.stringContaining('every 15 min')]);
  });

  it('shows no direction pills for a single-direction route', () => {
    render(
      <HeadwaySparkline
        byHour={{ 6: 20 }}
        onPeriodChange={() => {}}
        allowExpand
        directionOptions={[{ key: 'only', label: 'Northbound', byHour: { 6: 20 } }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    expect(within(screen.getByRole('dialog')).queryByRole('group', { name: 'Schedule direction' })).not.toBeInTheDocument();
  });

  // #1819 (CIV-2949, Ryan 2026-11-25: "Hour beside the period name, no hover text").
  it('names the hovered hour beside the period, with no hover text on the bars', () => {
    const { container } = render(<HeadwaySparkline byHour={{ 16: 10, 17: 8 }} period="pmPeak" onPeriodChange={() => {}} />);
    expect(container.querySelector('[title]')).toBeNull();
    expect(screen.getByTestId('hovered-period-name').textContent).toBe('PM peak');
    const area = container.querySelector('.cursor-pointer') as HTMLElement;
    area.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 48, right: 240, bottom: 48, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(area, { clientX: ((SPARKLINE_HOURS.indexOf(17) + 0.5) / SPARKLINE_HOURS.length) * 240 });
    expect(screen.getByTestId('hovered-period-name').textContent).toBe('PM peak · 5 PM');
    fireEvent.mouseLeave(area);
    expect(screen.getByTestId('hovered-period-name').textContent).toBe('PM peak');
  });

  describe('slowerDirectionKey', () => {
    it('picks the direction with the longer typical headway', () => {
      expect(slowerDirectionKey([
        { key: 'east', byHour: { 7: 17, 8: 16, 9: 13, 10: 13, 11: 14 } },
        { key: 'west', byHour: { 7: 15, 8: 14, 9: 14, 10: 14, 11: 15, 23: 28 } },
      ])).toBe('west');
    });

    it('breaks a median tie on the longer average headway', () => {
      expect(slowerDirectionKey([
        { key: 'east', byHour: { 7: 14, 8: 14, 9: 14 } },
        { key: 'west', byHour: { 7: 14, 8: 14, 9: 14, 23: 28 } },
      ])).toBe('west');
    });

    it('keeps the first direction on a tie and skips directions with no hours', () => {
      expect(slowerDirectionKey([
        { key: 'a', byHour: { 7: 20 } },
        { key: 'b', byHour: { 7: 20 } },
      ])).toBe('a');
      expect(slowerDirectionKey([{ key: 'empty', byHour: {} }, { key: 'b', byHour: { 7: 10 } }])).toBe('b');
      expect(slowerDirectionKey(undefined)).toBeNull();
    });
  });

  it('stacks both full-day charts by pattern, each key under its clock times (CIV-3754)', () => {
    render(
      <HeadwaySparkline
        byHour={{ 8: 15 }}
        onPeriodChange={() => {}}
        allowExpand
        title="KI"
        directionOptions={[
          {
            key: 'west', label: 'Westbound', byHour: { 8: 20 }, tripTime: { byHour: { 8: 120 } },
            stackedByHour: { 8: [{ label: 'to Bramalea', headway: 30, color: '#111111' }, { label: 'to Kitchener', headway: 60, color: '#222222' }] },
            stackedLegend: [{ label: 'to Bramalea', color: '#111111' }, { label: 'to Kitchener', color: '#222222' }],
            tripStack: { 8: [{ label: 'to Bramalea', color: '#111111', minutes: 35 }, { label: 'to Kitchener', color: '#222222', minutes: 85 }] },
            tripLegend: [{ label: 'to Bramalea', color: '#111111' }, { label: 'to Kitchener', color: '#222222' }],
          },
          { key: 'east', label: 'Eastbound', byHour: { 8: 30 }, tripTime: { byHour: { 8: 110 } } },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    const freqKey = within(dialog).getByTestId('full-day-frequency-legend');
    const tripKey = within(dialog).getByTestId('full-day-trip-time-legend');
    expect(freqKey).toHaveTextContent('to Bramalea' + 'to Kitchener');
    expect(tripKey).toHaveTextContent('to Bramalea' + 'to Kitchener');
    for (const key of [freqKey, tripKey]) expect(key.previousElementSibling).toHaveAttribute('data-testid', 'full-day-clock-labels');
    expect(within(dialog).getAllByTestId('trip-time-piece')).toHaveLength(2);
    // The 5 AM column after the night is always labelled, so its bar reads as the next morning.
    const lastLabel = within(dialog).getAllByTestId('full-day-clock-labels')[0].lastElementChild!.firstElementChild!;
    expect(lastLabel).toHaveTextContent('5 AM');
    expect(lastLabel.className).not.toMatch(/\bhidden\b/);
    // A direction without patterns keeps its plain bars and no key.
    expect(within(dialog).getAllByTestId('full-day-frequency-legend')).toHaveLength(1);
  });

  it('shows both directions at once: 2x2 grid, one shared hour, a screen-reader-only readout (CIV-704)', () => {
    render(
      <HeadwaySparkline
        byHour={{ 7: 30, 12: 20, 17: 25 }}
        onPeriodChange={() => {}}
        allowExpand
        title="Route 14"
        directionOptions={[
          { key: 'east', label: 'Eastbound', byHour: { 7: 30, 12: 20, 17: 25, 21: 30 }, tripTime: { byHour: { 7: 38, 12: 41, 17: 52 } } },
          { key: 'west', label: 'Westbound', byHour: { 7: 40, 12: 30, 17: 35 }, tripTime: { byHour: { 7: 36, 17: 50 } } },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    // No toggle: both directions, each with a frequency chart and a trip time chart.
    expect(within(dialog).queryByRole('group', { name: 'Schedule direction' })).not.toBeInTheDocument();
    const blocks = within(dialog).getAllByTestId('full-day-direction');
    expect(blocks).toHaveLength(2);
    const strips = within(dialog).getAllByTestId('trip-time-strip');
    expect(strips).toHaveLength(2);
    // Each trip time chart is titled once, on its own title row.
    expect(within(dialog).getAllByTestId('full-day-trip-time-heading')).toHaveLength(2);
    // A row per direction: its heading, then Frequency beside Trip time (stacked on a phone).
    const grid = within(dialog).getByTestId('full-day-grid');
    expect(within(grid).getAllByText(/^(Eastbound|Westbound)$/)).toHaveLength(2);
    for (const block of blocks) {
      expect(block.children[0]).toHaveTextContent(/^(Eastbound|Westbound)$/);
      const row = block.children[1];
      expect(row).toHaveClass('sm:grid-cols-2');
      expect(row.children[0].querySelector('.relative.z-10.flex')).not.toBeNull();
      expect(row.children[1].querySelector('[data-testid="trip-time-strip"]')).not.toBeNull();
      // Every chart has its own clock row directly under it.
      for (const cell of Array.from(row.children)) expect(cell.lastElementChild).toHaveAttribute('data-testid', 'full-day-clock-labels');
    }
    expect(within(dialog).getAllByTestId('full-day-clock-labels')).toHaveLength(4);
    // Four charts at the paired height (96px on desktop).
    const columns = dialog.querySelectorAll<HTMLElement>('.relative.z-10.flex > div > div');
    expect(columns.length).toBeGreaterThan(0);
    for (const column of columns) expect(column.style.height).toBe('96px');
    for (const strip of strips) expect((strip.querySelector('[data-testid="trip-time-bar"]')!.parentElement as HTMLElement).style.height).toBe('96px');
    // Eastbound 9 p.m. and Westbound noon have trips but no trip time: nothing is drawn, as for an hour with no trips (CIV-1102).
    expect(within(dialog).queryAllByTestId('trip-time-missing')).toHaveLength(0);
    // No native title tooltips in the full-day view.
    expect(dialog.querySelectorAll('[title]:not([aria-label])')).toHaveLength(0);

    const readout = within(dialog).getByTestId('full-day-readout');
    // The readout is screen-reader text only: nothing visible, no space reserved.
    expect(readout).toHaveClass('sr-only');
    expect(readout.className).not.toMatch(/min-h|mt-/);
    expect(readout.textContent).toBe('');
    // Hovering a trip-time bar reports the hour once, then each direction's line.
    const eastBars = within(strips[0]).getAllByTestId('trip-time-bar');
    fireEvent.mouseEnter(eastBars[2].parentElement!);
    expect(Array.from(readout.children).map(line => line.textContent)).toEqual([
      '5 PM',
      'Eastbound: every 25 min; about 52 min',
      'Westbound: every 35 min; about 50 min',
    ]);
    // Each chart shows its own number for that hour above it; a chart with no value there shows nothing.
    const values = within(dialog).getAllByTestId('full-day-chart-value').map(el => el.textContent);
    expect(values).toEqual(['5 PM: every 25 min', '5 PM: about 52 min', '5 PM: every 35 min', '5 PM: about 50 min']);
    // The same hour is lit in all four charts; each title line names the hour, never its period (#1820).
    expect(dialog.querySelectorAll('[data-testid="sparkline-hover-column"]')).toHaveLength(2);
    expect(within(dialog).queryAllByTestId('hovered-period-name')).toHaveLength(0);
    const lit = (strip: HTMLElement) => within(strip).getAllByTestId('trip-time-bar').filter(bar => bar.className.includes('opacity-75') || bar.className.includes('opacity-100'));
    expect(lit(strips[1])).toHaveLength(1);
    fireEvent.mouseLeave(strips[0].querySelector(".items-end")!);
    expect(readout.textContent).toBe('');
    expect(within(dialog).getAllByTestId('full-day-chart-value').map(el => el.textContent)).toEqual(['', '', '', '']);
    expect(dialog.querySelectorAll('[data-testid="sparkline-hover-column"]')).toHaveLength(0);
    expect(within(dialog).queryAllByTestId('hovered-period-name')).toHaveLength(0);

    // Hovering the second direction's frequency chart shows its period's band in both directions.
    const chart = blocks[1].querySelector('.relative.z-10.flex')!.parentElement!;
    chart.getBoundingClientRect = () => ({ left: 0, width: 240, top: 0, height: 100, right: 240, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(chart, { clientX: ((SPARKLINE_HOURS.indexOf(7) + 0.5) / SPARKLINE_HOURS.length) * 240 });
    expect(within(dialog).getAllByTestId('sparkline-hover-band').length).toBeGreaterThanOrEqual(2);
    expect(within(blocks[0]).getAllByTestId('sparkline-hover-band').length).toBeGreaterThanOrEqual(1);
    expect(within(blocks[1]).getAllByTestId('sparkline-hover-band').length).toBeGreaterThanOrEqual(1);
    expect(Array.from(readout.children).map(line => line.textContent)).toEqual([
      '7 AM',
      'Eastbound: every 30 min; about 38 min',
      'Westbound: every 40 min; about 36 min',
    ]);
    fireEvent.mouseLeave(chart);
    expect(within(dialog).queryAllByTestId('sparkline-hover-band')).toHaveLength(0);
  });

  it('gives a single-direction route the same grid: clock row, y axis and hover number under each chart (CIV-704)', () => {
    render(
      <HeadwaySparkline
        byHour={{ 7: 30, 17: 25 }}
        onPeriodChange={() => {}}
        allowExpand
        directionOptions={[{ key: 'only', label: 'Northbound', byHour: { 7: 30, 17: 25 }, tripTime: { byHour: { 7: 38, 17: 52 } } }]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    // One block, no direction heading (the title already names the route), frequency left and trip time right.
    const [block] = within(dialog).getAllByTestId('full-day-direction');
    expect(within(dialog).getAllByTestId('full-day-direction')).toHaveLength(1);
    expect(block.children).toHaveLength(1);
    const row = block.children[0];
    expect(row.children).toHaveLength(2);
    expect(row.children[0].querySelector('.relative.z-10.flex')).not.toBeNull();
    expect(row.children[1].querySelector('[data-testid="trip-time-strip"]')).not.toBeNull();
    // A clock row directly under each chart, and a y axis on each.
    for (const cell of Array.from(row.children)) {
      expect(cell.lastElementChild).toHaveAttribute('data-testid', 'full-day-clock-labels');
      expect(within(cell as HTMLElement).getByTestId('full-day-axis')).toBeInTheDocument();
    }
    expect(within(dialog).getAllByTestId('full-day-clock-labels')).toHaveLength(2);
    // Same paired height as the two-direction grid.
    expect(dialog.querySelector<HTMLElement>('.relative.z-10.flex > div > div')!.style.height).toBe('96px');
    // Hovering a trip-time bar: each chart's own number above it, and the screen-reader line.
    fireEvent.mouseEnter(within(dialog).getAllByTestId('trip-time-bar')[1].parentElement!);
    expect(within(dialog).getAllByTestId('full-day-chart-value').map(el => el.textContent)).toEqual(['5 PM: every 25 min', '5 PM: about 52 min']);
    expect(Array.from(within(dialog).getByTestId('full-day-readout').children).map(line => line.textContent)).toEqual(['5 PM', 'every 25 min; about 52 min']);
    expect(dialog.querySelectorAll('[data-testid="sparkline-hover-column"]')).toHaveLength(1);
    fireEvent.mouseLeave(within(dialog).getAllByTestId('trip-time-strip')[0].querySelector('.items-end')!);
    expect(within(dialog).getAllByTestId('full-day-chart-value').map(el => el.textContent)).toEqual(['', '']);
  });

  it('adds the loop note to the desktop trip time header for a loop route only (CIV-704)', () => {
    const open = (loop: boolean) => {
      const { unmount } = render(
        <HeadwaySparkline
          byHour={{ 7: 30, 17: 25 }}
          onPeriodChange={() => {}}
          allowExpand
          directionOptions={[{ key: 'only', label: 'Loop', byHour: { 7: 30, 17: 25 }, tripTime: { byHour: { 7: 38, 17: 52 }, ...(loop ? { loop: true as const } : {}) } }]}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
      const header = within(screen.getByRole('dialog')).getByTestId('full-day-trip-time-heading');
      const text = header.textContent;
      unmount();
      return text;
    };
    expect(open(true)).toBe('Trip time (one full loop)');
    expect(open(false)).toBe('Trip time');
  });

  it('keeps the toggle and one grid block for a route with more than two directions', () => {
    render(
      <HeadwaySparkline
        byHour={{ 6: 20 }}
        onPeriodChange={() => {}}
        allowExpand
        directionOptions={[
          { key: 'a', label: 'A', byHour: { 6: 20 }, tripTime: { byHour: { 6: 30 } } },
          { key: 'b', label: 'B', byHour: { 6: 40 } },
          { key: 'c', label: 'C', byHour: { 6: 25 } },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('group', { name: 'Schedule direction' })).toBeInTheDocument();
    expect(within(dialog).getAllByTestId('full-day-direction')).toHaveLength(1);
    expect(within(dialog).getAllByTestId('full-day-axis').length).toBeGreaterThan(0);
    // The picked direction (B, the slowest) has no trip time: no strip and no orphan clock row beside it.
    expect(within(dialog).queryAllByTestId('trip-time-strip')).toHaveLength(0);
    expect(within(dialog).getAllByTestId('full-day-clock-labels')).toHaveLength(1);
  });
});

describe('full-day y axis', () => {
  it('labels trips per hour, rising and evenly spaced, at the top of a bar with that many trips (CIV-1311)', () => {
    // Shortest headway 5 min = 12 trips an hour at full height: ticks 12, 8, 4 and 0 (CIV-1343), a third of the chart apart.
    const ticks = tripsPerHourAxisTicks(1 / 5, 96);
    expect(ticks.map(t => t.label)).toEqual(['12', '8', '4', '0']);
    expect(ticks.map(t => t.fraction)).toEqual([1, 2 / 3, 1 / 3, 0]);
    // An every-15 bar (4 trips an hour) tops out at the "4" tick.
    expect(sparklineBarHeight(15, 1 / 5, 96)).toBe(Math.round(96 / 3));
    expect(tripsPerHourAxisTicks(0, 96)).toEqual([]);
    expect(tripsPerHourAxisTicks(1 / 5, 44).length).toBeLessThanOrEqual(3);
    // A phone's 44px chart still gets two ticks above 0: 6 trips an hour at the top gives 6, 3 and 0.
    expect(tripsPerHourAxisTicks(1 / 10, 44).map(t => t.label)).toEqual(['6', '3', '0']);
    // Every gap between ticks is the same, and values rise going up.
    for (const max of [1 / 3, 1 / 7.5, 1 / 12, 1 / 20, 1 / 30, 1 / 60]) {
      const t = tripsPerHourAxisTicks(max, 96);
      const values = t.map(x => Number(x.label));
      for (let i = 1; i < values.length; i++) expect(values[i - 1] - values[i]).toBe(values[0] - (values[1] ?? 0));
      for (let i = 1; i < t.length; i++) expect(t[i - 1].fraction).toBeGreaterThan(t[i].fraction);
    }
  });

  it('draws one axis per chart, shared scales across both directions', () => {
    render(
      <HeadwaySparkline
        byHour={{ 7: 10, 8: 20 }}
        onPeriodChange={() => {}}
        allowExpand
        directionOptions={[
          { key: 'east', label: 'Eastbound', byHour: { 7: 10, 8: 20 }, tripTime: { byHour: { 7: 30, 8: 60 } } },
          { key: 'west', label: 'Westbound', byHour: { 7: 20, 8: 30 }, tripTime: { byHour: { 7: 15, 8: 30 } } },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    const axes = within(dialog).getAllByTestId('full-day-axis');
    expect(axes).toHaveLength(4);
    expect(axes[0].textContent).toBe(axes[2].textContent);
    // Trip time: Westbound's 30-minute bar is half the shared 60-minute top, not full height.
    const westBars = within(within(dialog).getAllByTestId('trip-time-strip')[1]).getAllByTestId('trip-time-bar');
    expect(westBars.map(b => b.style.height)).toEqual(['24px', '48px']);
  });
});

describe('HeadwaySparkline branch pieces with one name (CIV-512)', () => {
  it('two branches sharing a name keep two pieces through re-renders, never piling up', () => {
    const twin = (faded?: boolean) => ({ 8: [
      { label: 'Donlands via Laird', headway: 30, color: '#00f', faded },
      { label: 'Donlands via Laird', headway: 30, color: '#f0f' },
    ] });
    const { container, rerender } = render(<HeadwaySparkline byHour={{ 8: 15 }} stackedByHour={twin()} />);
    const pieces = () => container.querySelectorAll('.relative.z-10.flex .rounded-full > div').length;
    expect(pieces()).toBe(2);
    // Like hovering TTC 51's Northbound rows and leaving: another direction's two branches, then back.
    const other = { 8: [
      { label: 'Leslie Station via Laird', headway: 30, color: '#00f' },
      { label: 'Don Mills via Laird', headway: 30, color: '#f0f', faded: true },
    ] };
    for (let i = 0; i < 5; i++) {
      rerender(<HeadwaySparkline byHour={{ 8: 15 }} stackedByHour={other} />);
      rerender(<HeadwaySparkline byHour={{ 8: 15 }} stackedByHour={twin()} />);
    }
    expect(pieces()).toBe(2);
  });
});

describe('HeadwaySparkline fixed scale (CIV-512)', () => {
  it('draws both full-day directions on the route\'s one y axis, not each on its own', () => {
    render(
      <HeadwaySparkline
        byHour={{ 7: 10, 8: 10 }}
        onPeriodChange={() => {}}
        allowExpand
        scaleMaxFreq={1 / 5}
        directionOptions={[
          { key: 'east', label: 'Eastbound', byHour: { 7: 10, 8: 10 } },
          { key: 'west', label: 'Westbound', byHour: { 7: 5, 8: 5 } },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    const dialog = screen.getByRole('dialog');
    const tallestIn = (block: Element) => Math.max(...[...block.querySelectorAll<HTMLElement>('.relative.z-10.flex .rounded-full')].map(el => parseFloat(el.style.height) || 0));
    const [east, west] = within(dialog).getAllByTestId('full-day-direction');
    expect(tallestIn(east)).toBe(48); // every 10 on an every-5 axis: half of the 96px chart
    expect(tallestIn(west)).toBe(96);
  });
});

describe('HeadwaySparkline full-day link', () => {
  const directions = [
    { key: 'southbound', label: 'Southbound', byHour: { 6: 30, 12: 20, 18: 25, 24: 45 } },
    { key: 'northbound', label: 'Northbound', byHour: { 6: 15, 12: 10, 18: 12, 24: 20 } },
    { key: 'loop', label: 'Loop', byHour: { 6: 15, 12: 10, 18: 12, 24: 20 } },
  ];
  const renderChart = () => render(
    <HeadwaySparkline byHour={{ 6: 30, 12: 20, 18: 25, 24: 45 }} onPeriodChange={() => {}} allowExpand title="Route 14" directionOptions={directions} />,
  );

  it('opens on the linked direction and writes changes back', () => {
    window.history.replaceState(null, '', '/?route=ttc%3A%3A14&fullday=1&fdir=northbound');
    const { unmount } = renderChart();
    const dialog = screen.getByRole('dialog', { name: 'Route 14 full-day schedule' });
    expect(within(dialog).getByRole('button', { name: 'Northbound' })).toHaveAttribute('aria-pressed', 'true');

    // Southbound is the slower direction, so picking it leaves the direction out of the URL.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Southbound' }));
    expect(window.location.search).toBe('?route=ttc%3A%3A14&fullday=1');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close schedule' }));
    expect(window.location.search).toBe('?route=ttc%3A%3A14');

    fireEvent.click(screen.getByRole('button', { name: 'Expand schedule' }));
    expect(window.location.search).toBe('?route=ttc%3A%3A14&fullday=1');
    unmount();
    expect(window.location.search).toBe('?route=ttc%3A%3A14');
    window.history.replaceState(null, '', '/');
  });

});

// CIV-2973 step 2: a count series (Fleet's vehicles by time of day) never reads as minutes between trips.
describe('CountSparkline', () => {
  it('draws counts with the hover text it is given, never "every … min"', async () => {
    const { CountSparkline } = await import('../HeadwaySparkline');
    const { container } = render(<CountSparkline countByHour={{ 12: 1790, 17: 1900 }} color="#888" label="buses" period="midday" hourTitle={h => `${h}: buses`} onPeriodChange={() => {}} />);
    expect(container.textContent).not.toMatch(/every|min\b/);
    expect(container.querySelector('[title="12: buses"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /expand/i })).toBeNull();
  });
});

// CIV-3803 (Ryan, 2026-12-02, "1": "times right under the bars, branch names below"): on every route card chart with a
// branch legend, the clock times sit directly under the bars and the branch names come after them.
describe('route card chart: times under the bars, branch names below (CIV-3803)', () => {
  it('draws the clock times before the branch legend', () => {
    const stacked = { 8: [{ label: 'Union', headway: 20, color: '#00f' }, { label: 'Queens Quay', headway: 20, color: '#f0f' }] };
    const { container } = render(<HeadwaySparkline byHour={{ 8: 10 }} stackedByHour={stacked} />);
    const legend = screen.getByTestId('sparkline-branch-legend');
    const times = screen.getByText('6 AM');
    const bars = container.querySelector('.relative.z-10.flex')!;
    // Document order: bars, then times, then the legend.
    expect(bars.compareDocumentPosition(times) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(times.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(legend).getByText('Union')).toBeTruthy();
  });

  it('keeps the same order in the full-day view, where one row of times sits under both charts', () => {
    const stacked = { 8: [{ label: 'Union', headway: 20, color: '#00f' }, { label: 'Queens Quay', headway: 20, color: '#f0f' }] };
    render(<HeadwaySparkline byHour={{ 8: 10 }} stackedByHour={stacked} expanded tripTime={{ byHour: { 8: 38 } }} />);
    const legend = screen.getByTestId('sparkline-branch-legend');
    const times = screen.getAllByText('6 AM').at(-1)!;
    expect(times.compareDocumentPosition(legend) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
