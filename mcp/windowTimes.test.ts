import { describe, expect, it } from 'vitest';
import { window } from './toolHelpers';

// Equal from_time and to_time once read as a 24-hour window ("22:00" to "22:00" labelled "10 PM-10 PM" with
// evening-tail figures); both given and equal is an error instead. One time alone keeps its default other end.
describe('a time window with equal start and end times', () => {
  it('errors when both times are given and equal, in any spelling', () => {
    expect(() => window({ from_time: '22:00', to_time: '22:00' })).toThrow(/end time after the start time/);
    expect(() => window({ from_time: '22:00', to_time: '10 PM' })).toThrow(/end time after the start time/);
    expect(() => window({ from_time: '0:00', to_time: '0:00' })).toThrow(/end time after the start time/);
  });

  it('leaves a window with only one time given, on its default other end', () => {
    expect(window({ from_time: '22:00' })).toMatchObject({ start: 1320, end: 1440 });
    expect(window({ from_time: '0:00' })).toMatchObject({ start: 0, end: 1440 });
    expect(window({ to_time: '04:00' })).toMatchObject({ start: 0, end: 240 });
    expect(window({})).toBeNull();
  });

  it('still runs a window past midnight, and an ordinary one', () => {
    expect(window({ from_time: '22:00', to_time: '04:00' })).toMatchObject({ start: 1320, end: 1680 });
    expect(window({ from_time: '10:00', to_time: '18:00' })).toMatchObject({ start: 600, end: 1080 });
  });
});
