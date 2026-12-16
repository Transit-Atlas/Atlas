import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { fleetByMode, fleetModes, modeScheduledByPeriod } from '../fleetModes';
import FleetModePanel from '../FleetModeTable';
import { modeLabel } from '../../../../shared/modes';
import { FLEET_MODE_TEXT, STUDIO_REDESIGN_TEXT, fleetNetworkText } from '../../../../shared/studioWording';
import type { StudioVehiclesFile } from '../../../../shared/studioVehicles';

// CIV-4421: an agency running more than one mode gets one Fleet row per mode, each with its own counts, and no combined total.
const g = (routes: string[], modes: number[] | undefined, scheduled: number) => ({ routes, modes, scheduled, implied: scheduled, runningMin: 60, layoverMin: null, atTarget: {} });
// A TTC-like file: subway trains, a light-rail line, streetcars and buses (midday 2026-12-02: 79, 25, 188, 1,009).
const ttc = {
  slug: 'ttc', feed: 'f.zip', referenceDate: '20261202',
  periods: {
    midday: [g(['1'], [1], 79), g(['6'], [100], 25), g(['501'], [0], 120), g(['504'], [0], 68), g(['7'], [3], 1009)],
    evening: [g(['1'], [1], 78), g(['501'], [0], 171), g(['7'], [3], 819)],
  },
} as unknown as StudioVehiclesFile;
const only = (groups: ReturnType<typeof g>[]) => ({ ...ttc, periods: { midday: groups } }) as unknown as StudioVehiclesFile;

describe('Fleet by mode (CIV-4421)', () => {
  it('splits the scheduled vehicles by mode, in the shared mode order, never adding modes together', () => {
    expect(fleetByMode(ttc, 'midday')).toEqual([{ mode: 1, scheduled: 79 }, { mode: 100, scheduled: 25 }, { mode: 0, scheduled: 188 }, { mode: 3, scheduled: 1009 }]);
    expect(fleetModes(ttc)).toEqual([1, 100, 0, 3]);
    expect(modeScheduledByPeriod(ttc, 100)).toMatchObject({ midday: 25, evening: null, amPeak: null });
  });

  it('keeps one panel for a one-mode agency, and for a file it cannot split', () => {
    expect(fleetModes(only([g(['7'], [3], 10), g(['8'], [3], 5)]))).toEqual([]);
    expect(fleetModes(only([g(['7'], [3], 10), g(['501'], undefined, 5)]))).toEqual([]);
    expect(fleetModes(only([g(['7'], [3], 10), g(['501'], [0, 3], 5)]))).toEqual([]);
    expect(fleetByMode(ttc, 'late')).toBeNull();
  });

  const props = { vehicles: ttc, period: 'midday' as const, setPeriod: () => {}, modes: [1, 100, 0, 3], scheduled: fleetByMode(ttc, 'midday') };

  it('with neither live counts nor a figure for the day there is no table, and the chart names its mode (CIV-6205)', () => {
    const { container } = render(<FleetModePanel {...props} scheduled={null} runningNow={null} />);
    expect(container.querySelectorAll('table')).toHaveLength(0);
    // Its title, above the chart and saying the day it is for, with nothing but the blank hover line under the chart: on a
    // Saturday it read as a "Subway/Metro" heading over nothing.
    const title = screen.getByText(FLEET_MODE_TEXT.chartTitle(modeLabel(1)));
    const chart = container.querySelector('svg, [role="img"], [role="group"]') ?? container.children[1];
    expect(title.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText(new RegExp(modeLabel(1)))).toHaveLength(1);
    expect(container.querySelector('[aria-live]')!.textContent!.trim()).toBe('');
  });

  it('with a table naming the modes the chart has no title of its own', () => {
    render(<FleetModePanel {...props} runningNow={null} />);
    expect(screen.queryByText(FLEET_MODE_TEXT.chartTitle(modeLabel(1)))).toBeNull();
  });

  it('shows each mode its own in-service and scheduled counts, and a mode with no positions says so', () => {
    const { container } = render(<FleetModePanel {...props} runningNow={{ onTrip: 1100, noTrip: 40, byMode: { 0: 150, 3: 900, 100: 20 } }} />);
    const cells = [...container.querySelectorAll('tbody tr')].map(tr => [...tr.querySelectorAll('th, td')].map(c => c.textContent));
    expect(cells).toEqual([
      [modeLabel(1), FLEET_MODE_TEXT.noPositions, '79'],
      [modeLabel(100), '20', '25'],
      [modeLabel(0), '150', '188'],
      [modeLabel(3), '900', '1,009'],
      ['Not on a trip', '40', ''],
    ]);
    expect(screen.getAllByText(fleetNetworkText([1, 3]).inServiceNow)).toHaveLength(1);
    expect(screen.getByText(STUDIO_REDESIGN_TEXT.scheduledNow)).toBeTruthy();
    // No combined total anywhere: neither the scheduled sum (1,301) nor the in-service sum.
    expect(container.textContent).not.toMatch(/1,301|1,100/);
    // The chart follows the first mode; at rest its line stays blank, as the table already says the figure.
    expect(container.textContent).not.toContain('79 trains at midday');
    // A mode with no positions reads "No data" on one line in quiet grey (CIV-6082; Ryan on "No live positions": "not good wording lol").
    expect(FLEET_MODE_TEXT.noPositions).toBe('No data');
    const noData = screen.getByText(FLEET_MODE_TEXT.noPositions);
    expect(noData.className).toContain('text-[var(--text-muted)]');
    expect(noData.parentElement?.className).toContain('whitespace-nowrap');
  });

  it('leaves the scheduled column out when there is no scheduled figure to show, never blank', () => {
    const { container } = render(<FleetModePanel {...props} scheduled={null} runningNow={{ onTrip: 1100, noTrip: null, byMode: { 3: 900 } }} />);
    expect(container.textContent).not.toContain(STUDIO_REDESIGN_TEXT.scheduledNow);
    expect([...container.querySelectorAll('tbody tr')].map(tr => tr.querySelectorAll('td').length)).toEqual([1, 1, 1, 1]);
  });

  it('keeps the old whole-network row above the modes while the count has no per-mode split', () => {
    const { container } = render(<FleetModePanel {...props} runningNow={{ onTrip: 1100, noTrip: null }} />);
    const tables = container.querySelectorAll('table');
    expect(tables).toHaveLength(2);
    expect(tables[0].textContent).toContain('1,100');
    expect(tables[1].textContent).not.toContain(fleetNetworkText([1, 3]).inServiceNow);
    expect([...tables[1].querySelectorAll('tbody th')].map(c => c.textContent)).toEqual([1, 100, 0, 3].map(modeLabel));
  });
});
