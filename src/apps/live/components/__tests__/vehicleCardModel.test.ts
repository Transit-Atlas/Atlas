import { describe, expect, it } from 'vitest';
import { delayLabel, placedRows, vehicleCardName, vehicleCardRows, vehicleRowName } from '../../../../../shared/vehicleCardModel';
import { vehicleModeWord } from '../../../../../shared/format';

const base = { headsign: 'Humber Loop', directionId: 0, speedKmh: 23, delayMin: 7.2, statusLabel: null, status: 'late' as const };

describe('vehicle card content', () => {
  it('maps direction, destination, speed and schedule', () => {
    expect(vehicleCardRows(base, 'Neville Park', 'shortTurn')).toEqual([
      { label: 'Direction', value: 'to Neville Park' },
      { label: 'Ends at', value: 'Humber Loop', tag: 'Turns back early' },
      { label: 'Speed', value: '23 km/h' },
      { label: 'Status', value: '7 min late', status: 'late' },
    ]);
  });
  it('omits what the feed did not give and never repeats the destination as direction', () => {
    const rows = vehicleCardRows({ ...base, speedKmh: null, delayMin: null, status: 'no_data' }, 'Humber Loop');
    // A trip to the line's end: "Direction" only, as on every other card in the list (CIV-1043).
    expect(rows).toEqual([{ label: 'Direction', value: 'to Humber Loop' }]);
    // A short turn (its last stop on the line) adds where it ends, tagged; with no direction known, only where the trip ends (no tag).
    const quiet = { speedKmh: null, delayMin: null, status: 'no_data' as const };
    expect(vehicleCardRows({ ...base, ...quiet, headsign: 'Broadview & Queen' }, 'Distillery', 'shortTurn'))
      .toEqual([{ label: 'Direction', value: 'to Distillery' }, { label: 'Ends at', value: 'Broadview & Queen', tag: 'Turns back early' }]);
    // A branch (504B) runs to its own end: that is its direction, untagged.
    expect(vehicleCardRows({ ...base, ...quiet, headsign: 'Broadview' }, 'Distillery', 'branch')).toEqual([{ label: 'Direction', value: 'to Broadview' }]);
    // A destination from the feed, with no shape to say what kind of trip it is: where it ends, untagged.
    expect(vehicleCardRows({ ...base, ...quiet, headsign: 'Broadview' }, 'Distillery'))
      .toEqual([{ label: 'Direction', value: 'to Distillery' }, { label: 'Ends at', value: 'Broadview' }]);
    expect(vehicleCardRows({ ...base, speedKmh: null, delayMin: null, status: 'no_data' }, null)).toEqual([{ label: 'Ends at', value: 'Humber Loop' }]);
  });
  it('says on time and early in the list wording', () => {
    expect(delayLabel({ delayMin: 1, statusLabel: null })).toBe('On time');
    expect(delayLabel({ delayMin: -3, statusLabel: null })).toMatch(/early$/);
  });
  it('names a vehicle only when the feed gives a fleet label', () => {
    expect(vehicleCardName({ id: 'a1b2c3d4-0000-0000-0000-000000000000', vehicleLabel: null }, 'Bus')).toBeNull();
    expect(vehicleCardName({ id: 'x', vehicleLabel: '4412' }, vehicleModeWord(0))).toBe('4412');
    expect(vehicleCardName({ id: 'x', vehicleLabel: '8123' }, vehicleModeWord(3))).toBe('Bus 8123');
  });
  it('labels every vehicle row the same way: the vehicle name, never the destination (CIV-899)', () => {
    // A streetcar route can run buses and the feed doesn't say which (CIV-926): the fleet number stands alone.
    expect(vehicleRowName({ id: '4578', vehicleLabel: null }, 0, vehicleModeWord(0))).toBe('4578');
    expect(vehicleRowName({ id: 'x', vehicleLabel: '4412' }, 3, vehicleModeWord(0))).toBe('4412');
    expect(vehicleRowName({ id: 'a1b2c3d4-0000-0000-0000-000000000000', vehicleLabel: null }, 2, vehicleModeWord(0))).toBe('Vehicle 3');
    expect(vehicleRowName({ id: 'a1b2c3d4-0000-0000-0000-000000000000', vehicleLabel: null }, 2, 'Bus')).toBe('Vehicle 3');
  });
});

describe('placedRows (CIV-1068)', () => {
  const rows = [{ label: 'Direction', value: 'to High Park' }, { label: 'Ends at', value: 'Spadina', tag: 'Turns back early' }, { label: 'Speed', value: '0 km/h' }];
  it('holds Direction and Ends at back until the vehicles are placed by their trips (a card opened from a link)', () => {
    expect(placedRows(rows, false)).toEqual([{ label: 'Speed', value: '0 km/h' }]);
  });
  it('shows every row once they are', () => {
    expect(placedRows(rows, true)).toEqual(rows);
  });
});

describe('vehicle card: Vehicle, Next stop and Updated (CIV-2024)', () => {
  const v = { ...base, id: '4477', vehicleLabel: null, nextStop: 'Dundas St West at Bathurst St', tsEpoch: 1000 };
  it('leads with the vehicle number, adds the next stop and how long ago the feed placed it', () => {
    const rows = vehicleCardRows(v, 'Dundas West', undefined, 1025);
    expect(rows[0]).toEqual({ label: 'Vehicle', value: '4477' });
    expect(rows).toContainEqual({ label: 'Next stop', value: 'Dundas St West at Bathurst St' });
    expect(rows.at(-1)).toEqual({ label: 'Updated', value: '25 sec ago' });
  });
  it('says "At <stop>" while the vehicle stands at a stop (CIV-2034)', () => {
    const rows = vehicleCardRows({ ...v, atStop: true }, 'Dundas West', undefined, 1025);
    expect(rows).toContainEqual({ label: 'At', value: 'Dundas St West at Bathurst St' });
    expect(rows.map(r => r.label)).not.toContain('Next stop');
  });
  it('counts whole minutes from a minute on', () => {
    expect(vehicleCardRows(v, 'Dundas West', undefined, 1000 + 130).at(-1)?.value).toBe('2 min ago');
  });
  it('leaves out a row the feed gave nothing for', () => {
    const rows = vehicleCardRows({ ...v, id: 'a1b2c3d4-0000-0000-0000-000000000000', nextStop: null, tsEpoch: null }, 'Dundas West', undefined, 1025);
    expect(rows.map(r => r.label)).not.toContain('Vehicle');
    expect(rows.map(r => r.label)).not.toContain('Next stop');
    expect(rows.map(r => r.label)).not.toContain('Updated');
  });
});

describe('vehicle card: measured Status and Left (CIV-2033)', () => {
  const v = { ...base, id: '4477', vehicleLabel: null, nextStop: 'King St West at Portland St', atStop: true, tsEpoch: 1000 };
  it('Status reads the measured figure and a Left row names the stop it was measured at, before Updated', () => {
    const rows = vehicleCardRows(v, 'Distillery', undefined, 1025, { stopName: 'King St West at Peter St', delaySec: 14 * 60 + 10, status: 'late' });
    expect(rows.slice(-3)).toEqual([
      { label: 'Status', value: '14 min late', status: 'late' },
      { label: 'Last stop passed', value: 'King St West at Peter St' },
      { label: 'Updated', value: '25 sec ago' },
    ]);
  });
  it('reads early and on time in the list wording, at the status the server gave', () => {
    const at = (delaySec: number, status: 'early' | 'on_time' | 'late') => vehicleCardRows(v, 'Distillery', undefined, undefined, { stopName: 'X', delaySec, status }).find(r => r.label === 'Status');
    expect(at(-3 * 60, 'early')).toEqual({ label: 'Status', value: '3 min early', status: 'early' });
    expect(at(40, 'on_time')).toEqual({ label: 'Status', value: 'On time', status: 'on_time' });
  });
  it('a stop the stops file has no name for gives Status but no Left row, as Next stop leaves its row out', () => {
    const rows = vehicleCardRows(v, 'Distillery', undefined, 1025, { stopName: null, delaySec: 6 * 60, status: 'late' });
    expect(rows).toContainEqual({ label: 'Status', value: '6 min late', status: 'late' });
    expect(rows.map(r => r.label)).not.toContain('Last stop passed');
  });
  it('with nothing measured, keeps the feed\'s own Status and adds no Left row', () => {
    const rows = vehicleCardRows(v, 'Distillery', undefined, 1025, null);
    expect(rows).toContainEqual({ label: 'Status', value: '7 min late', status: 'late' });
    expect(rows.map(r => r.label)).not.toContain('Last stop passed');
  });
});
