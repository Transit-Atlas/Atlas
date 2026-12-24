import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../../types/gtfs';
import { renameCalendarServices } from '../calendar-service-renames';

const cal = (service_id: string) => ({ service_id, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date: '20251201', end_date: '20270201' });
const feed = (calendar: string[], tripServices: string[]) => ({
  calendar: calendar.map(cal),
  trips: tripServices.map((service_id, i) => ({ trip_id: `t${i}`, route_id: 'HAM', service_id })),
}) as unknown as GtfsData;

// CIV-6175: Tangipahoa's trips run on "mtwtf", its only calendar row is "WD".
describe('renameCalendarServices (CIV-6175)', () => {
  it('gives the unused calendar row the service id the trips use', () => {
    const r = renameCalendarServices(feed(['WD'], ['mtwtf', 'mtwtf']), [{ from: 'WD', to: 'mtwtf' }]);
    expect(r.renamed).toBe(1);
    expect(r.stale).toEqual([]);
    expect(r.gtfs.calendar.map(c => c.service_id)).toEqual(['mtwtf']);
  });
  it('leaves a feed that fixed it as published and reports the entry stale', () => {
    const fixed = feed(['mtwtf'], ['mtwtf']);
    const r = renameCalendarServices(fixed, [{ from: 'WD', to: 'mtwtf' }]);
    expect(r.renamed).toBe(0);
    expect(r.stale).toHaveLength(1);
    expect(r.gtfs).toBe(fixed);
  });
  it('never renames a row trips use, or onto a service that has its own row', () => {
    expect(renameCalendarServices(feed(['WD'], ['WD', 'mtwtf']), [{ from: 'WD', to: 'mtwtf' }]).renamed).toBe(0);
    expect(renameCalendarServices(feed(['WD', 'mtwtf'], ['mtwtf']), [{ from: 'WD', to: 'mtwtf' }]).renamed).toBe(0);
  });
});
