import { describe, expect, it } from 'vitest';
import { vehicleTooltipHtml } from '../mapHtml';
import { getVehicleColors } from '../../../shared/colors';
import type { LiveVehicle } from '../../context/LiveVehiclesMapOverlay';

const vehicle = (partial: Partial<LiveVehicle>): LiveVehicle => ({
  id: '1', routeShortName: '504', displayName: '504', tripId: 't1', lat: 0, lon: 0, bearing: null, speedKmh: null,
  tsEpoch: null, delayMin: null, headsign: null, directionId: null, vehicleLabel: null, status: 'no_data', agencySlug: 'ttc',
  ...partial,
});

describe('vehicleTooltipHtml (Live dot hover)', () => {
  it('uses the cards\' schedule text (delayLabel), including the feed\'s own label', () => {
    expect(vehicleTooltipHtml(vehicle({ delayMin: 7, status: 'late' }))).toContain('7 min late');
    expect(vehicleTooltipHtml(vehicle({ delayMin: -3, status: 'early' }))).toContain('3 min early');
    expect(vehicleTooltipHtml(vehicle({ delayMin: 1, status: 'on_time' }))).toContain('On time');
    expect(vehicleTooltipHtml(vehicle({ delayMin: 7, status: 'late', statusLabel: 'Delayed <b>' }))).toContain('Delayed &lt;b&gt;');
    expect(vehicleTooltipHtml(vehicle({}))).not.toContain('Status');
  });

  it('names the route as the list does and says where the vehicle is going', () => {
    const html = vehicleTooltipHtml(vehicle({ routeShortName: '506', displayName: 'Carlton', headsign: 'Spadina' }));
    expect(html).toContain('506 Carlton');
    expect(html).not.toContain('Route 506');
    expect(html).toContain('to Spadina');
    expect(html).not.toContain('replacement bus');
    // No destination: no second line at all.
    const bare = vehicleTooltipHtml(vehicle({ routeShortName: '506', displayName: 'Carlton' }));
    expect(bare).toContain('506 Carlton');
    expect(bare).not.toContain('to Spadina');
  });

  it('says so when the timetable names the trip a replacement bus, with its branch', () => {
    const html = vehicleTooltipHtml(vehicle({ routeShortName: '506', displayName: 'Carlton', headsign: 'Spadina', replacementBus: '506B' }));
    expect(html).toContain('506 Carlton');
    expect(html).toContain('to Spadina');
    expect(html).toContain('506B replacement bus');
    // A replacement bus with no named branch still says so, and a branch is never guessed from the number alone.
    expect(vehicleTooltipHtml(vehicle({ routeShortName: '506', displayName: 'Carlton', replacementBus: '' }))).toContain('replacement bus');
    expect(vehicleTooltipHtml(vehicle({ routeShortName: '506B', displayName: 'Carlton' }))).not.toContain('replacement bus');
  });

  it('colours the status like the cards, following colour-vision mode', () => {
    const late = vehicle({ delayMin: 7, status: 'late' });
    expect(vehicleTooltipHtml(late)).toContain(getVehicleColors('late').border);
    expect(vehicleTooltipHtml(late, 'friendly')).toContain(getVehicleColors('late', 'friendly').border);
  });
});
