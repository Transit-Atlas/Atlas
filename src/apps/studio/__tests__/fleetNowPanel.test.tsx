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

  it('live figure too: the table carries both, the line stays blank at rest', () => {
    const { container } = panel({ onTrip: 40, noTrip: null });
    expect(screen.getAllByRole('rowheader').map(h => h.textContent)).toEqual(['In service', 'Scheduled']);
    expect(container.textContent).not.toContain('32 buses in the evening');
  });

  it('hovering Scheduled names the moment its figure is for: the middle of the part of the day', () => {
    panel({ onTrip: 40, noTrip: null });
    expect(screen.getByText('Scheduled').getAttribute('title')).toBe('Scheduled at 9 PM, the middle of this part of the day.');
    expect(readFileSync('src/apps/studio/FleetModeTable.tsx', 'utf8')).toContain('title={scheduledAtText(period)}');
    // The builder's own moment: if it stops counting at the middle, these words must change too.
    expect(readFileSync('pipeline/vehiclePatterns.ts', 'utf8')).toContain('const mid = (window.start + window.end) / 2;');
  });

  it('reads live counts only while Time is Now', () => {
    const src = readFileSync('src/apps/studio/Fleet.tsx', 'utf8');
    expect(src).toMatch(/useNetworkInService\(slug, view === 'fleet' && isNow\)/);
    expect(src).toMatch(/scheduledOne = isNow \? \(nowFleet\?\./);
  });

  it('a picked time of day leaves the weekday scheduled figure out on a non-weekday service day, as Now does', () => {
    const src = readFileSync('src/apps/studio/Fleet.tsx', 'utf8');
    // The fleet file is Weekday only, so the picked branch (single mode and per mode) reads the same service day Now reads.
    expect(src).toMatch(/const weekdayToday = now\?\.day === 'Weekday';/);
    expect(src).toMatch(/scheduledOne = isNow \? \(nowFleet\?\.scheduled \?\? null\) : weekdayToday \? \(fleet\?\.scheduled \?\? null\) : null;/);
    expect(src).toMatch(/: \(weekdayToday && vehicles && vehicles !== 'missing' \? fleetByMode\(vehicles, period\) : null\);/);
  });
});
