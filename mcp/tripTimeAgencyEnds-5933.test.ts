import { describe, expect, it } from 'vitest';
import { tripHeader } from './tripTools';

// CIV-5933 (#1759): trip_time with also_agencies gave LA Metro's schedule end date and dropped Big Blue Bus's.
describe('trip_time end dates with more than one agency', () => {
  const read = { from: ['Downtown Santa Monica'], to: ['7th St/Metro Center'], fromAll: [], toAll: [], readOn: '2026-12-16', scheduleEnds: '2027-01-31' };
  it("lists each agency's own end date beside the earliest", () => {
    const h = tripHeader([
      { label: 'LA Metro', scheduleEnds: '2027-06-27' },
      { label: 'Big Blue Bus', scheduleEnds: '2027-01-31' },
    ], read, 'Weekday');
    expect(h.scheduleValidThrough).toBe('2027-01-31');
    expect(h.scheduleValidThroughByAgency).toEqual([
      { agency: 'LA Metro', scheduleValidThrough: '2027-06-27' },
      { agency: 'Big Blue Bus', scheduleValidThrough: '2027-01-31' },
    ]);
  });
  it("carries no older-file warning when the earliest end date is another agency's: the per-agency list is the disclosure", () => {
    const h = tripHeader([
      { label: 'LA Metro', scheduleEnds: '2027-06-27' },
      { label: 'Big Blue Bus', scheduleEnds: '2027-01-31' },
    ], read, 'Weekday');
    expect(h).not.toHaveProperty('scheduleWarning');
  });
  it('adds nothing for one agency (Spokane and every single-agency answer stay as they were)', () => {
    const h = tripHeader([{ label: 'Spokane Transit', scheduleEnds: '2027-01-17' }], { ...read, scheduleEnds: '2027-01-17' }, 'Weekday');
    expect(h).not.toHaveProperty('scheduleValidThroughByAgency');
    expect(h.scheduleValidThrough).toBe('2027-01-17');
  });
});
