import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_LIVE_ARCHIVE_BUCKET, DEFAULT_SERVICE_DAY_END_HOUR, liveAgencyConfig, localDate, localDow, localHour, localMinute, localSecond, localServiceStart, serviceDateAtLocal } from '../../shared/liveAgencyConfig';
import { loadLiveAgencyConfig, loadTrafficSignals } from '../live/live-agency-config';
import { serviceWindowFolders, torontoServiceStart } from '../live/live-fetch-archive';

describe('liveAgencyConfig', () => {
  it('gives the TTC its own places and labels, the shared 6 a.m. day end (CIV-5478), in the shared bucket', () => {
    const c = liveAgencyConfig('ttc', 'America/Toronto');
    expect(c.bucket).toBe('atlas-live');
    expect(c.positionsPrefix('2026-10-01')).toBe('positions/ttc/2026-10-01/');
    expect(c.serviceDayEndHour).toBe(6);
    expect(c.carhouses).toHaveLength(3);
    expect(c.notDiversions).toHaveLength(4); // the carhouses plus the Dufferin Gate loop
    expect(c.directionLabels).toBe('headsignFirstWordBound');
  });
  it('reads Kingston from atlas-live (CIV-1906) and gives it none of the TTC places', () => {
    const c = liveAgencyConfig('kingston', 'America/Toronto');
    expect(c.bucket).toBe('atlas-live');
    expect(c.positionsPrefix('2026-11-15')).toBe('positions/kingston/2026-11-15/');
    expect(c.carhouses).toEqual([]);
    expect(c.notDiversions).toEqual([]);
    expect(c.directionLabels).toBe('mostCommonHeadsign');
    expect(c.serviceDayEndHour).toBe(6);
  });
  it('uses the default bucket for an agency without its own', () => {
    expect(liveAgencyConfig('hamilton', 'America/Toronto').bucket).toBe(DEFAULT_LIVE_ARCHIVE_BUCKET);
  });
  it('refuses a missing or unknown timezone', () => {
    expect(() => liveAgencyConfig('x', undefined)).toThrow(/timezone/);
    expect(() => liveAgencyConfig('x', 'Mars/Olympus')).toThrow();
  });
  it('counts a trip as run only after a timed stop for the TTC alone (CIV-4235)', () => {
    expect(loadLiveAgencyConfig('ttc').deliveredNeedsTimedStop).toBe(true);
    for (const slug of ['kingston', 'hamilton', 'mbta']) expect(loadLiveAgencyConfig(slug).deliveredNeedsTimedStop).toBe(false);
    expect(liveAgencyConfig('ttc', 'America/Toronto').deliveredNeedsTimedStop).toBe(false); // read from the config file, not the slug
  });
  it('loads the timezone from config/agencies', () => {
    expect(loadLiveAgencyConfig('ttc').timeZone).toBe('America/Toronto');
    expect(loadLiveAgencyConfig('kingston').timeZone).toBe('America/Toronto');
    expect(() => loadLiveAgencyConfig('../ttc')).toThrow(/bad slug/);
  });
});

describe('local time in the agency zone', () => {
  it('finds the service-day end in summer and winter time', () => {
    expect(localServiceStart('2026-10-16', 'America/Toronto', 4)).toBe(Date.parse('2026-10-16T08:00:00Z') / 1000);
    expect(localServiceStart('2026-12-01', 'America/Toronto', 4)).toBe(Date.parse('2026-12-01T09:00:00Z') / 1000);
    // A fixed UTC-8 zone (Etc/GMT+8 is UTC-8): a real zone's future offset changes with the runner's time zone data,
    // e.g. America/Vancouver in December 2026 read UTC-8 on one Node and UTC-7 on CI's.
    expect(localServiceStart('2026-12-01', 'Etc/GMT+8', 3)).toBe(Date.parse('2026-12-01T11:00:00Z') / 1000);
    expect(localServiceStart('2026-12-01', 'America/St_Johns', 4)).toBe(Date.parse('2026-12-01T07:30:00Z') / 1000); // half-hour zone
  });
  it('matches the TTC helper it replaces', () => {
    for (const d of ['2026-03-08', '2026-07-01', '2026-11-01', '2026-11-02']) expect(localServiceStart(d, 'America/Toronto', DEFAULT_SERVICE_DAY_END_HOUR)).toBe(torontoServiceStart(d));
  });
  it('puts 4:30 AM on the previous service day, and 6 AM on its own (CIV-5478)', () => {
    expect(serviceDateAtLocal('2026-12-13', 4)).toBe('2026-12-12');
    expect(serviceDateAtLocal('2026-12-01', 5)).toBe('2026-11-30');
    expect(serviceDateAtLocal('2026-12-13', 6)).toBe('2026-12-13');
  });
  it('gives the local date and hour', () => {
    expect(localDate(Date.parse('2026-10-16T02:00:00Z'), 'America/Toronto')).toBe('2026-10-15');
    expect(localHour(Date.parse('2026-10-16T02:00:00Z'), 'America/Toronto')).toBe(22);
  });
  it('gives the local minute, second and weekday, midnight included', () => {
    const ms = Date.parse('2026-10-16T02:34:56Z'); // 10:34:56 PM Thursday in Toronto (EDT)
    expect([localHour(ms, 'America/Toronto'), localMinute(ms, 'America/Toronto'), localSecond(ms, 'America/Toronto'), localDow(ms, 'America/Toronto')]).toEqual([22, 34, 56, 4]);
    const midnight = Date.parse('2026-11-22T05:00:00Z'); // 12:00:00 AM Sunday in Toronto (EST)
    expect([localDate(midnight, 'America/Toronto'), localHour(midnight, 'America/Toronto'), localDow(midnight, 'America/Toronto')]).toEqual(['2026-11-22', 0, 0]);
  });
  it('is the one agency-clock home: the migrated readers build no Intl clock of their own', () => {
    for (const f of ['shared/nowPeriod.ts', 'shared/liveVehicleDelay.ts', 'shared/liveNetworkByHour.ts', 'shared/onDemandAvailability.ts']) {
      expect(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), f).not.toContain('Intl.DateTimeFormat');
    }
    const mcpClock = readFileSync(new URL('../../mcp/nowClock.ts', import.meta.url), 'utf8');
    expect(mcpClock).not.toContain('hour12');
    expect(mcpClock).not.toContain('DOW.indexOf');
  });
  it('cuts today\'s archive folder at the agency\'s own day end', () => {
    const now = Date.parse('2026-12-01T15:00:00Z');
    const f = serviceWindowFolders(1, now, { timeZone: 'Etc/GMT+8', serviceDayEndHour: 3 });
    expect(f.map(x => x.day)).toEqual(['2026-11-30', '2026-12-01']);
    expect(f[1].cutBefore).toBe(Date.parse('2026-12-01T11:00:00Z') / 1000);
  });
});

describe('loadTrafficSignals (CIV-4173)', () => {
  it('reads the TTC signal file and gives an agency without one no signals (no red-light tags)', () => {
    const ttc = loadTrafficSignals('ttc');
    expect(ttc!.length).toBeGreaterThan(2000);
    expect(ttc!.some(s => s.name === 'Spadina Ave / King St W')).toBe(true);
    expect(loadTrafficSignals('kingston')).toBeNull();
  });
});

describe("Live leaves out the agency's excluded headsigns (#2279, #2280)", () => {
  it("reads the config's list, trimmed and in lower case; an agency without any lists none (Kingston's \"Not In Service\" is every agency's rule since CIV-4946)", () => {
    expect([...liveAgencyConfig('x', 'America/Toronto', { excludeTripHeadsigns: [' Training Run '] }).excludedHeadsigns]).toEqual(['training run']);
    expect(loadLiveAgencyConfig('kingston').excludedHeadsigns.size).toBe(0);
    expect(liveAgencyConfig('ttc', 'America/Toronto').excludedHeadsigns.size).toBe(0);
  });
});
