// CIV-5299/5300 (Ryan picked 1 on both): the Live vehicle card as a header (vehicle, direction, status), a stop strip of the
// trip's left stops (each with its status) up to the next stop, and speed and update time as small print, all from the
// card's own rows.
import { describe, expect, it } from 'vitest';
import { nextStopIdAfter, vehicleCardLayout, vehicleCardRows, type MeasuredStatus } from '../vehicleCardModel';
import { tidyStopName } from '../liveStopName';
import { LEFT_STOP_LABEL, NEXT_STOP_LABEL, UPDATED_LABEL, VEHICLE_LABEL } from '../liveWording';

const v = { id: '2367', vehicleLabel: '2367', headsign: 'Hamilton', directionId: 1, speedKmh: 24, delayMin: null, statusLabel: null, status: 'late' as const, nextStop: 'King at James', atStop: false, tsEpoch: 1000 };
const measured: MeasuredStatus = {
  stopName: 'Main at Gage', delaySec: 360, status: 'late',
  stops: [
    { stopId: 'a', name: 'Eastgate', delaySec: 30, status: 'on_time' },
    { stopId: 'b', name: 'Main at Gage', delaySec: 360, status: 'late' },
  ],
};

describe('vehicleCardLayout (CIV-5299/5300)', () => {
  const rows = vehicleCardRows(v, 'Hamilton', undefined, 1020, measured);
  const layout = vehicleCardLayout(rows, measured);
  it('leads with the vehicle, its direction and its status', () => {
    expect(layout.vehicle).toBe(rows.find(r => r.label === VEHICLE_LABEL)?.value ?? null);
    expect(layout.direction?.value).toMatch(/Hamilton/);
    expect(layout.status?.status).toBe('late');
  });
  it('lists each left stop with its own status, then the next stop', () => {
    expect(layout.stops.map(s => [s.name, s.status, !!s.next])).toEqual([['Eastgate', 'on_time', false], ['Main at Gage', 'late', false], ['King at James', null, true]]);
    expect(layout.stops[2].label).toBe(NEXT_STOP_LABEL);
    expect(layout.stops.map(s => s.stopId)).toEqual(['a', 'b', undefined]);
  });
  it('keeps speed and update time as small print, and no row is lost', () => {
    expect(layout.smallPrint).toEqual([expect.stringMatching(/^Speed /), expect.stringMatching(new RegExp(`^${UPDATED_LABEL} `))]);
    expect(rows.some(r => r.label === LEFT_STOP_LABEL)).toBe(true);
  });
  it('without the trip read, shows only the next stop', () => {
    expect(vehicleCardLayout(vehicleCardRows(v, 'Hamilton', undefined, 1020, null), null).stops.map(s => s.name)).toEqual(['King at James']);
  });
  it('CIV-6092: the next stop on a loop is the pattern stop after the last left one, not the one matching name', () => {
    // A loop direction serving one name twice under different ids (TTC 511 "Exhibition Loop"): name matching
    // finds two stops and gives up; following the last left stop gives the visit ahead (the second Loop).
    const loop = [{ stops: [{ stopId: 'loop-a', name: 'Exhibition Loop' }, { stopId: 'mid', name: 'Princes Gates' }, { stopId: 'loop-b', name: 'Exhibition Loop' }, { stopId: 'end', name: 'Queens Quay' }] }];
    expect(nextStopIdAfter(loop, [{ name: 'Princes Gates', stopId: 'mid' }], 'Exhibition Loop')).toBe('loop-b');
    expect(nextStopIdAfter(loop, [{ name: 'Exhibition Loop', stopId: 'loop-a' }], 'Princes Gates')).toBe('mid');
    // No stop left yet: the pattern's first stop, even when its name comes round again later.
    expect(nextStopIdAfter(loop, [], 'Exhibition Loop')).toBe('loop-a');
    // By name when the reader sends no id for the last left stop.
    expect(nextStopIdAfter(loop, [{ name: 'Princes Gates' }], 'Exhibition Loop')).toBe('loop-b');
    // A next name the pattern does not follow the last left stop with: no match, never a guess.
    expect(nextStopIdAfter(loop, [{ name: 'Princes Gates', stopId: 'mid' }], 'Nowhere')).toBeNull();
  });
  it('shows stop names sent in capitals in normal case, as Live names other stops', () => {
    const caps = { ...measured, stops: [{ stopId: 'a', name: 'BAY AT VINE', delaySec: 0, status: 'on_time' as const }] };
    const l = vehicleCardLayout(vehicleCardRows({ ...v, nextStop: 'KING AT JAMES' }, 'Hamilton', undefined, 1020, caps), caps);
    expect(l.stops.map(s => s.name)).toEqual([tidyStopName('BAY AT VINE'), tidyStopName('KING AT JAMES')]);
    expect(l.stops[0].name).not.toBe('BAY AT VINE');
  });
});
