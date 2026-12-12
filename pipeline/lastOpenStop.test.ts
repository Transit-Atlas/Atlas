import { describe, it, expect } from 'vitest';
import { lastOpenStopByTrip as lastOpenStopFor } from './lastOpenStop';

// The agencies with lastOpenStopNames (CIV-4022): closed stops skipped.
const lastOpenStopByTrip = (stopTimes: Parameters<typeof lastOpenStopFor>[0]) => lastOpenStopFor(stopTimes, true);

const st = (trip_id: string, stop_id: string, seq: number, closed = false) => ({
  trip_id, stop_id, stop_sequence: String(seq),
  pickup_type: closed ? '1' : '0', drop_off_type: closed ? '1' : '0',
});

describe('lastOpenStopByTrip (CIV-4022)', () => {
  it('skips a closed layover last stop', () => {
    // #2174: LA Metro 40 ends at "Division 13 Layover", closed to riders.
    const m = lastOpenStopByTrip([st('t', 'a', 1), st('t', 'plaza', 2), st('t', 'layover', 3, true)]);
    expect(m.get('t')).toBe('plaza');
  });
  it('keeps the last stop when every stop is closed, so the trip is not lost (cdta 93)', () => {
    const m = lastOpenStopByTrip([st('t', 'a', 1, true), st('t', 'b', 2, true)]);
    expect(m.get('t')).toBe('b');
  });
  it('ignores a closed first stop', () => {
    const m = lastOpenStopByTrip([st('t', 'garage', 1, true), st('t', 'a', 2), st('t', 'b', 3)]);
    expect(m.get('t')).toBe('b');
  });
  it('treats a stop closed only one way as open', () => {
    const m = lastOpenStopByTrip([st('t', 'a', 1), { ...st('t', 'b', 2), pickup_type: '1' }]);
    expect(m.get('t')).toBe('b');
  });
  it('keeps a terminal closed on one trip but open on others, so that trip is not moved out of its group (Spokane 11)', () => {
    const m = lastOpenStopByTrip([
      st('a', 'arena', 1), st('a', 'river', 2), st('a', 'arena', 3),
      st('b', 'arena', 1, true), st('b', 'river', 2), st('b', 'arena', 3, true),
    ]);
    expect(m.get('a')).toBe('arena');
    expect(m.get('b')).toBe('arena');
  });
});

describe('lastOpenStopByTrip without the agency setting (CIV-4022 is agency-level)', () => {
  it('keeps the last stop, closed or not', () => {
    const st = (trip: string, stop: string, seq: number, closed = false) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), pickup_type: closed ? '1' : '0', drop_off_type: closed ? '1' : '0' });
    expect(lastOpenStopFor([st('t', 'a', 1), st('t', 'plaza', 2), st('t', 'layover', 3, true)]).get('t')).toBe('layover');
  });
});

describe('lastOpenStopByTrip skips stops named as a layover (CIV-4022)', () => {
  // LA Metro marks these open to riders, so only their names say they are layovers.
  const named = (name: string) => [{ stop_id: 'a', stop_name: 'Main / 1st' }, { stop_id: 'b', stop_name: 'Main / 2nd' }, { stop_id: 'lay', stop_name: name }];
  it.each([
    ['105', 'Marlton / King Layover'],
    ['210', 'Cahuenga / Yucca Layover'],
    ['28', 'San Vicente / Carrillo Layover'],
    ['10/48', 'Arden Layover'],
  ])('LA Metro %s: never named "%s"', (_route, name) => {
    const m = lastOpenStopFor([st('t', 'a', 1), st('t', 'b', 2), st('t', 'lay', 3)], true, named(name));
    expect(m.get('t')).toBe('b');
  });
  it('matches the whole word only, case-insensitive', () => {
    const stops = [{ stop_id: 'a', stop_name: 'A' }, { stop_id: 'x', stop_name: 'LAYOVER BAY' }, { stop_id: 'y', stop_name: 'Layovers Rd' }];
    expect(lastOpenStopFor([st('t', 'a', 1), st('t', 'x', 2)], true, stops).get('t')).toBe('a');
    expect(lastOpenStopFor([st('t', 'a', 1), st('t', 'y', 2)], true, stops).get('t')).toBe('y');
  });
  it('leaves a layover name alone without the agency setting', () => {
    expect(lastOpenStopFor([st('t', 'a', 1), st('t', 'lay', 2)], false, named('Arden Layover')).get('t')).toBe('lay');
  });
});
