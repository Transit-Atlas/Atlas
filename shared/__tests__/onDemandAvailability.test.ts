import { describe, expect, it } from 'vitest';
import { clockTime } from '../timeText';
import {
  isOnDemandActive,
  onDemandRunningState,
  formatOnDemandHoursLines,
  formatOnDemandHoursRange,
  isOnDemandStopShown,
  isOnDemandZoneShown,
  isFridayServiceDayIn,
  localDateIn,
  onDemandZonesInEffect,
  withoutExpiredOnDemandZones,
  onDemandHoursConfirmed,
  onDemandRunningNote,
  resolveOnDemandZone,
  type OnDemandServiceDetails,
} from '../onDemandAvailability.js';
import { onDemandPickupSentence } from '../noticeCopy';

describe('isOnDemandActive', () => {
  const availability = {
    Weekday: [{ startHour: 6.5, endHour: 19.5 }] as const,
    Saturday: [] as const,
  };

  it('matches the selected day and period', () => {
    expect(isOnDemandActive(availability, 'Weekday', 'evening')).toBe(true);
    expect(isOnDemandActive(availability, 'Weekday', 'overnight')).toBe(false);
    expect(isOnDemandActive(availability, 'Saturday', 'evening')).toBe(false);
  });

  it('derives visibility from operating hours and current period boundaries', () => {
    expect(isOnDemandActive({ Weekday: [{ startHour: 5.5, endHour: 21.5 }] }, 'Weekday', 'evening')).toBe(true);
    expect(isOnDemandActive({ Weekday: [{ startHour: 5.5, endHour: 21.5 }] }, 'Weekday', 'overnight')).toBe(false);
  });

  it('keeps unknown schedules visible', () => {
    expect(isOnDemandActive(undefined, 'Saturday', 'overnight')).toBe(true);
  });
});

describe('formatOnDemandHoursLines', () => {
  it('combines day types with identical windows', () => {
    const lines = formatOnDemandHoursLines({
      Weekday: [{ startHour: 4.5, endHour: 26 }],
      Saturday: [{ startHour: 4.5, endHour: 26 }],
      Sunday: [{ startHour: 5.5, endHour: 25 }],
    });
    expect(lines).toMatchObject([
      { dayTypes: ['Weekday', 'Saturday'], text: 'Mon–Sat 4:30 AM–2 AM' },
      { dayTypes: ['Sunday'], text: 'Sun 5:30 AM–1 AM' },
    ]);
    expect(formatOnDemandHoursLines({
      Weekday: [{ startHour: 7, endHour: 19 }],
      Saturday: [{ startHour: 7, endHour: 19 }],
      Sunday: [{ startHour: 7, endHour: 19 }],
    })).toMatchObject([{ dayTypes: ['Weekday', 'Saturday', 'Sunday'], text: 'Daily 7 AM–7 PM' }]);
  });

  it('says "24 hours" for service round the clock, and only then (CIV-1095, Ryan)', () => {
    expect(formatOnDemandHoursRange({ startHour: 0, endHour: 24 })).toBe('24 hours');
    expect(formatOnDemandHoursRange({ startHour: 5, endHour: 29 })).toBe('24 hours');
    expect(formatOnDemandHoursRange({ startHour: 6, endHour: 6 })).toBe('24 hours');
    expect(formatOnDemandHoursLines({ Weekday: [{ startHour: 0, endHour: 24 }], Saturday: [{ startHour: 0, endHour: 24 }], Sunday: [{ startHour: 0, endHour: 24 }] }))
      .toMatchObject([{ text: 'Daily 24 hours' }]);
    expect(formatOnDemandHoursRange({ startHour: 0, endHour: 23.5 })).toBe('12 AM–11:30 PM');
    expect(formatOnDemandHoursRange({ startHour: 7, endHour: 24 })).toBe('7 AM–12 AM');
  });

  it('shows hours past 24 as next-day clock times, rounding to the minute', () => {
    const clock = (hour: number) => clockTime(hour * 60);
    expect(clock(4.5)).toBe('4:30 AM');
    expect(clock(26)).toBe('2 AM');
    expect(clock(24)).toBe('12 AM');
    expect(clock(24.25)).toBe('12:15 AM');
    expect(clock(12)).toBe('12 PM');
    expect(clock(18.583)).toBe('6:35 PM');
    expect(clock(5.917)).toBe('5:55 AM');
  });

  it('lists every window and marks days with no service', () => {
    expect(formatOnDemandHoursLines({
      Weekday: [{ startHour: 6, endHour: 10 }, { startHour: 14, endHour: 18 }],
      Saturday: [],
      Sunday: [],
    })).toMatchObject([
      { dayTypes: ['Weekday'], text: 'Mon–Fri 6–10 AM, 2–6 PM' },
      { dayTypes: ['Saturday', 'Sunday'], text: 'Sat–Sun: no service' },
    ]);
  });

  it('leaves out day types the data does not cover instead of guessing', () => {
    expect(formatOnDemandHoursLines(undefined)).toEqual([]);
    expect(formatOnDemandHoursLines({ Weekday: [{ startHour: 7, endHour: 19 }] })).toMatchObject([
      { dayTypes: ['Weekday'], text: 'Mon–Fri 7 AM–7 PM' },
    ]);
  });
});

describe('onDemandRunningNote', () => {
  const availability = { Weekday: [{ startHour: 7, endHour: 19 }], Saturday: [{ startHour: 9, endHour: 15 }], Sunday: [] };

  // CIV-2900 (Ryan, "1"): no running or not-running line, as fixed routes have none; only "Hours unavailable" stays.
  it('gives no note when the zone is running or not running', () => {
    expect(onDemandRunningNote(availability, 'Saturday', 'midday')).toBeNull();
    expect(onDemandRunningNote(availability, 'Weekday', 'amPeak')).toBeNull();
    expect(onDemandRunningNote(availability, 'Weekday', 'all')).toBeNull();
    expect(onDemandRunningNote(availability, 'Saturday', 'evening')).toBeNull();
    expect(onDemandRunningNote(availability, 'Sunday', 'midday')).toBeNull();
  });

  it('never claims service when hours are missing', () => {
    expect(onDemandRunningNote(undefined, 'Saturday', 'midday')).toBe('Hours unavailable');
    expect(onDemandRunningNote({ Weekday: [{ startHour: 7, endHour: 19 }] }, 'Saturday', 'midday')).toBe('Hours unavailable');
  });
});

describe('on-demand zone and stop resolution', () => {
  const zoneA = { properties: { areaName: 'Zone A' } };
  const zoneB = { properties: { areaName: 'Zone B' } };
  const service: OnDemandServiceDetails = {
    serviceName: 'Main service',
    features: [zoneA, zoneB],
    stopFeatures: [
      { properties: { stopName: 'Own stop' } },
      { properties: { stopName: 'A point', areaName: 'Zone A', serviceType: 'on-demand-transfer-point' } },
      { properties: { stopName: 'Shared', areaName: 'Zone A, Zone B' } },
    ],
    zoneMetadata: {
      'Zone A': { serviceName: 'Other service', availability: { Weekday: [{ startHour: 6, endHour: 9 }], Saturday: [], Sunday: [] } },
      'Zone B': { pickup: { method: 'connection-points' } },
    },
    availability: { Weekday: [{ startHour: 15, endHour: 19 }], Saturday: [], Sunday: [] },
  };

  it('never lets a separately named zone borrow the parent service hours', () => {
    const withoutHours: OnDemandServiceDetails = { ...service, zoneMetadata: { 'Zone A': { serviceName: 'Other service' } } };
    expect(resolveOnDemandZone(withoutHours, 'Zone A').availability).toBeUndefined();
    expect(resolveOnDemandZone(service, 'Zone B').availability).toBe(service.availability);
  });

  it('hides stops when their zone is not running and keeps own stops on the service hours', () => {
    expect(isOnDemandStopShown(service, service.stopFeatures![1].properties, 'Weekday', 'pmPeak')).toBe(false);
    expect(isOnDemandStopShown(service, service.stopFeatures![1].properties, 'Weekday', 'amPeak')).toBe(true);
    expect(isOnDemandStopShown(service, service.stopFeatures![0].properties, 'Weekday', 'pmPeak')).toBe(true);
    expect(isOnDemandStopShown(service, service.stopFeatures![0].properties, 'Saturday', 'midday')).toBe(false);
    // A stop shared by two zones shows while either is running.
    expect(isOnDemandStopShown(service, service.stopFeatures![2].properties, 'Weekday', 'pmPeak')).toBe(true);
    expect(isOnDemandZoneShown(service, 'Zone B', 'Saturday', 'midday')).toBe(false);
  });

  it('keeps stops with unknown hours visible but unconfirmed', () => {
    const unknown: OnDemandServiceDetails = { features: [], stopFeatures: [{ properties: {} }] };
    expect(isOnDemandStopShown(unknown, {}, 'Sunday', 'overnight')).toBe(true);
    expect(onDemandHoursConfirmed(unknown, [], 'Sunday')).toBe(false);
    expect(onDemandHoursConfirmed(service, ['Zone A'], 'Saturday')).toBe(true);
  });

  it('describes pickups for the clicked zone only', () => {
    expect(onDemandPickupSentence(service, 'Zone A')).toBe('This zone has 2 stops, shown on the map.');
    expect(onDemandPickupSentence(service, 'Zone B')).toBe('This area is a connection point.');
    expect(onDemandPickupSentence(service, undefined)).toBe('This service has 1 stop, shown on the map.');
    const transfer: OnDemandServiceDetails = { ...service, stopFeatures: [service.stopFeatures![1]] };
    expect(onDemandPickupSentence(transfer, 'Zone A')).toBe('This zone has 1 transfer point, shown on the map.');
    expect(onDemandPickupSentence({ ...transfer, zoneMetadata: {} }, 'Zone B')).toBeNull();
  });
});

describe('zones past their last day', () => {
  const service = {
    features: [{ properties: { areaName: 'Detour' } }, { properties: { areaName: 'Regular' } }],
    zoneMetadata: { Detour: { validUntil: '2026-12-31' } },
  };

  it('hides an ended zone from its first local day after, and keeps the rest', () => {
    expect(isOnDemandZoneShown(service, 'Detour', 'Weekday', 'all', '2026-12-31')).toBe(true);
    expect(isOnDemandZoneShown(service, 'Detour', 'Weekday', 'all', '2027-01-01')).toBe(false);
    expect(isOnDemandZoneShown(service, 'Regular', 'Weekday', 'all', '2027-01-01')).toBe(true);
  });

  it('reads today in the agency\'s time zone, and from the last zone on Earth when none is on file', () => {
    const now = new Date('2027-01-01T03:00:00Z');
    expect(localDateIn('America/Edmonton', now)).toBe('2026-12-31');
    expect(localDateIn('Europe/Paris', now)).toBe('2027-01-01');
    expect(localDateIn(undefined, now)).toBe('2026-12-31');
    expect(localDateIn('Mars/Olympus', now)).toBe('2026-12-31');
  });

  it('reads Friday service day in the agency zone, after midnight still Friday, and falls back to the viewer clock for a bad zone', () => {
    const toronto = (iso: string) => new Date(`${iso}-05:00`);
    expect(isFridayServiceDayIn('America/Toronto', toronto('2026-11-20T19:00:00'))).toBe(true); // Friday evening
    expect(isFridayServiceDayIn('America/Toronto', toronto('2026-11-21T01:30:00'))).toBe(true); // Saturday 1:30 AM: Friday's service
    expect(isFridayServiceDayIn('America/Toronto', toronto('2026-11-21T07:00:00'))).toBe(false); // Saturday daytime
    expect(isFridayServiceDayIn('America/Toronto', toronto('2026-11-20T00:30:00'))).toBe(false); // Friday 12:30 AM: Thursday's service
    const at = toronto('2026-11-21T01:30:00');
    expect(isFridayServiceDayIn('Mars/Olympus', at)).toBe(isFridayServiceDayIn(undefined, at));
  });
});

describe('zones with a first day (CIV-1753)', () => {
  const service = {
    features: [{ properties: { areaName: 'Old' } }, { properties: { areaName: 'New' } }, { properties: { areaName: 'Always' } }],
    stopFeatures: [{ properties: { areaName: 'New' } }, { properties: { areaName: 'Old, New' } }],
    zoneMetadata: { Old: { validUntil: '2026-12-31' }, New: { validFrom: '2027-01-01' }, Always: {} },
  };
  const inEffect = (today: string) => onDemandZonesInEffect(service, today).features.map(f => f.properties.areaName);

  it('hides a zone before its first day and shows it from that day on', () => {
    expect(isOnDemandZoneShown(service, 'New', 'Weekday', 'all', '2026-12-31')).toBe(false);
    expect(isOnDemandZoneShown(service, 'New', 'Weekday', 'all', '2027-01-01')).toBe(true);
    expect(isOnDemandZoneShown(service, 'New', 'Weekday', 'all', '2027-01-02')).toBe(true);
    expect(isOnDemandStopShown(service, { areaName: 'New' }, 'Weekday', 'all', '2026-12-31')).toBe(false);
  });

  it('swaps the old zone for the new one with no gap and no overlap', () => {
    expect(inEffect('2026-12-31')).toEqual(['Old', 'Always']);
    expect(inEffect('2027-01-01')).toEqual(['New', 'Always']);
    expect(inEffect('2027-01-02')).toEqual(['New', 'Always']);
    expect(onDemandZonesInEffect(service, '2026-12-31').stopFeatures).toHaveLength(1);
    expect(Object.keys(onDemandZonesInEffect(service, '2027-01-01').zoneMetadata ?? {})).toEqual(['New', 'Always']);
  });

  it('leaves a zone that starts later in what the release build keeps', () => {
    expect(withoutExpiredOnDemandZones(service, '2026-11-16').features).toHaveLength(3);
    expect(withoutExpiredOnDemandZones(service, '2027-01-01').features.map(f => f.properties.areaName)).toEqual(['New', 'Always']);
  });
});

describe('stop-only services', () => {
  it('lets stops follow their own service hours when that service has no polygon', () => {
    const service = {
      features: [{ properties: { areaName: 'Zone 1' } }],
      availability: undefined,
      zoneMetadata: {
        'Zone 1': { availability: { Weekday: [{ startHour: 6, endHour: 21 }] } },
        'Late Night On-Demand': { serviceName: 'Late Night On-Demand', availability: { Weekday: [{ startHour: 21, endHour: 23 }] } },
      },
    };
    const stop = { areaName: 'Late Night On-Demand' };
    expect(isOnDemandStopShown(service, stop, 'Weekday', 'evening')).toBe(true);
    expect(isOnDemandStopShown(service, stop, 'Weekday', 'midday')).toBe(false);
  });
});


describe('Friday hours of their own (#1440)', () => {
  const moonlight = { Friday: [{ startHour: 22.5, endHour: 26 }], Saturday: [{ startHour: 22.5, endHour: 26 }], Sunday: [] };

  it('reads a Friday-and-Saturday night service as one Fri–Sat row', () => {
    expect(formatOnDemandHoursLines(moonlight).map(line => line.text)).toEqual(['Fri–Sat 10:30 PM–2 AM', 'Sun: no service']);
    // The Fri–Sat row is bold on a weekday (Friday is one) and on Saturday.
    expect(formatOnDemandHoursLines(moonlight)[0].dayTypes).toEqual(['Weekday', 'Saturday']);
  });

  it('splits Mon–Thu from Fri when a weekday service runs longer on Fridays', () => {
    const lines = formatOnDemandHoursLines({ Weekday: [{ startHour: 6, endHour: 21 }], Friday: [{ startHour: 6, endHour: 23 }], Saturday: [{ startHour: 6, endHour: 21 }], Sunday: [] });
    expect(lines.map(line => line.text)).toEqual(['Mon–Thu, Sat 6 AM–9 PM', 'Fri 6 AM–11 PM', 'Sun: no service']);
  });

  it('never claims Monday to Thursday service from Friday hours', () => {
    expect(onDemandRunningState(moonlight, 'Weekday', 'late')).toBe('unknown');
    expect(isOnDemandActive(moonlight, 'Weekday', 'late')).toBe(isOnDemandActive({ Saturday: moonlight.Saturday, Sunday: [] }, 'Weekday', 'late'));
  });

  it('leaves services without Friday hours exactly as before', () => {
    expect(formatOnDemandHoursLines({ Weekday: [{ startHour: 6, endHour: 18 }], Saturday: [], Sunday: [] }).map(line => line.text)).toEqual(['Mon–Fri 6 AM–6 PM', 'Sat–Sun: no service']);
  });
});
