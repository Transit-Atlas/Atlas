import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FleetNowPanel } from '../Fleet';
import type { StudioVehiclesFile } from '../../../../shared/studioVehicles';

// Fleet's figures say each thing once: with only the scheduled figure, the chart line carries it and there is no
// table repeating it; with live figures too, the table carries them and the line stays blank at rest. Live figures
// are read only while the Time choice is Now, so a picked time of day never shows today's vehicles as its own.
const vehicles = {
  slug: 'x', feed: 'f.zip', referenceDate: '20261214',
  periods: { evening: [{ routes: ['7'], modes: [3], scheduled: 32, implied: 32, runningMin: 60, layoverMin: null, atTarget: {} }] },
} as unknown as StudioVehiclesFile;
const panel = (runningNow: { onTrip: number; noTrip: null } | null) =>
  render(<FleetNowPanel vehicles={vehicles} period="evening" setPeriod={() => {}} modes={[3]} runningNow={runningNow} scheduled={32} />);

describe('Fleet panel figures say each thing once', () => {
  it('one figure only: no table, the line carries it', () => {
    const { container } = panel(null);
    expect(screen.queryByRole('rowheader', { name: 'Scheduled' })).toBeNull();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(container.textContent).toContain('32 buses in the evening');
  });

  // CIV-6532: a one-mode agency with no live figure (Kingston) shows only the line; at Now its figure is the hour's count.
  it('one figure only at Now: the line gives the hour\'s own count, not the part of the day\'s', () => {
    const hourly = { ...vehicles, periods: { evening: [{ ...vehicles.periods.evening![0], scheduledByHour: { 19: 30, 20: 28 } }] } } as unknown as StudioVehiclesFile;
    const { container } = render(<FleetNowPanel vehicles={hourly} period="evening" setPeriod={() => {}} modes={[3]} runningNow={null} scheduled={30} scheduledHour={19} />);
    expect(container.textContent).toContain('30 buses at 7 PM');
    expect(container.textContent).not.toContain('32 buses in the evening');
  });

  // CIV-6532: an hour after the service day's 2 AM (Kingston, Sunday 3:30 AM) is the chart's 27, not 3: the line names it
  // from the hour's own count (0 included), else the part of the day's.
  it('at Now in the night tail, the line gives the hour\'s count, or the part of the day\'s where the hour has none', () => {
    const night = (byHour: Record<number, number>) => ({ ...vehicles, periods: { overnight: [{ ...vehicles.periods.evening![0], scheduled: 0, scheduledByHour: byHour }] } }) as unknown as StudioVehiclesFile;
    const at3 = render(<FleetNowPanel vehicles={night({ 3: 0 })} period="overnight" setPeriod={() => {}} modes={[3]} runningNow={null} scheduled={0} scheduledHour={3} />);
    expect(at3.container.textContent).toContain('0 buses at 3 AM');
    at3.unmount();
    const none = render(<FleetNowPanel vehicles={night({ 4: 1 })} period="overnight" setPeriod={() => {}} modes={[3]} runningNow={null} scheduled={0} scheduledHour={3} />);
    expect(none.container.textContent).toContain('0 buses overnight');
  });

  it('live figure too: the table carries both, the line stays blank at rest', () => {
    const { container } = panel({ onTrip: 40, noTrip: null });
    expect(screen.getAllByRole('rowheader').map(h => h.textContent)).toEqual(['In service', 'Scheduled']);
    expect(container.textContent).not.toContain('32 buses in the evening');
  });

  // CIV-6391: at Now the figure is the clock hour's own count, taken at half past it, so the hover names that hour.
  it('hovering Scheduled at Now names the hour its count is for', () => {
    render(<FleetNowPanel vehicles={vehicles} period="evening" setPeriod={() => {}} modes={[3]} runningNow={{ onTrip: 40, noTrip: null }} scheduled={30} scheduledHour={19} />);
    expect(screen.getByText('Scheduled').getAttribute('title')).toBe('Scheduled at 7:30 PM, the middle of this hour.');
    const fleet = readFileSync('src/apps/studio/Fleet.tsx', 'utf8');
    expect(fleet).toContain('scheduledHour={hourlyNow?.hour ?? null}');
    expect(fleet).toContain('scheduledHour={hourlyNow?.byModeHour ?? null}');
  });

  it('hovering Scheduled names the moment its figure is for: the middle of the part of the day', () => {
    panel({ onTrip: 40, noTrip: null });
    expect(screen.getByText('Scheduled').getAttribute('title')).toBe('Scheduled at 9 PM, the middle of this part of the day.');
    expect(readFileSync('src/apps/studio/FleetModeTable.tsx', 'utf8')).toContain('title={scheduledAtText(period, scheduledHour)}');
    // The builder's own moment: if it stops counting at the middle, these words must change too.
    expect(readFileSync('pipeline/vehiclePatterns.ts', 'utf8')).toContain('const mid = (window.start + window.end) / 2;');
  });

  it('reads live counts only while Time is Now', () => {
    const src = readFileSync('src/apps/studio/Fleet.tsx', 'utf8');
    expect(src).toMatch(/useNetworkInService\(slug, view === 'fleet' && isNow\)/);
    expect(src).toMatch(/scheduledOne = isNow \? \(nowFleet\?\./);
  });

  // CIV-6391: the files carry Saturday and Sunday counts, so Now and a picked time of day both read the agency's own service day.
  it('a picked time of day reads the same service day Now reads, weekends included', () => {
    const src = readFileSync('src/apps/studio/Fleet.tsx', 'utf8');
    expect(src).toMatch(/const today = now\?\.day \?\? null;/);
    expect(src).toMatch(/agencyFleet\(vehiclesReady, nowPeriod, today\)/);
    expect(src).toMatch(/agencyFleet\(vehiclesReady, period, today\)/);
    expect(src).toMatch(/fleetByMode\(vehiclesReady, period, today\)/);
    expect(src).not.toMatch(/weekdayToday/);
  });
});
