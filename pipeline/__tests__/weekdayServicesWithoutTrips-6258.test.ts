import { describe, expect, it } from 'vitest';
import { weekdayServicesWithoutTrips } from '../feedDates.js';

const row = (service_id: string, days: string, start_date = '20260101', end_date = '20280101') => ({
  service_id, start_date, end_date,
  ...Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((d, i) => [d, days[i]])),
});
const trips = (...ids: string[]) => ids.map(service_id => ({ service_id }));
const TODAY = '20261216';

describe('weekdayServicesWithoutTrips (CIV-6258)', () => {
  const mooseJaw = { calendar: [row('2432', '1111100'), row('1', '0000010')], calendarDates: [{ service_id: '2432', date: '20261225', exception_type: '2' }], trips: trips('1', '1') };

  it('names the weekday service no trip uses (Moose Jaw)', () => {
    expect(weekdayServicesWithoutTrips(mooseJaw, TODAY)).toEqual(['2432']);
  });

  it('is empty once any trip runs on a weekday, by calendar or by an added date', () => {
    expect(weekdayServicesWithoutTrips({ ...mooseJaw, trips: trips('1', '2432') }, TODAY)).toEqual([]);
    expect(weekdayServicesWithoutTrips({ ...mooseJaw, calendarDates: [{ service_id: '1', date: '20261217', exception_type: '1' }] }, TODAY)).toEqual([]);
    expect(weekdayServicesWithoutTrips({ ...mooseJaw, calendarDates: [{ service_id: '1', date: '20261220', exception_type: '1' }] }, TODAY)).toEqual(['2432']);
  });

  it('is empty for a weekend-only agency, and for a weekday calendar that has ended', () => {
    expect(weekdayServicesWithoutTrips({ ...mooseJaw, calendar: [row('1', '0000011')] }, TODAY)).toEqual([]);
    expect(weekdayServicesWithoutTrips({ ...mooseJaw, calendar: [row('2432', '1111100', '20250101', '20251231'), row('1', '0000010')] }, TODAY)).toEqual([]);
  });

  it('does not take a weekday service that has ended as weekday service today', () => {
    const ended = { ...mooseJaw, calendar: [row('2432', '1111100'), row('old', '1111100', '20250101', '20251231'), row('1', '0000010')], trips: trips('old', '1') };
    expect(weekdayServicesWithoutTrips(ended, TODAY)).toEqual(['2432']);
  });
});
