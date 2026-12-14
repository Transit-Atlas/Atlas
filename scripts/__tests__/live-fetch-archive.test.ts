import { describe, expect, it } from 'vitest';
import { datesFromArgs, dayIsDone, daysOverFailedShare, splitSnapshot, fileSafe, serviceWindowFolders, torontoServiceStart, torontoDate, MAX_FAILED_SHARE } from '../live/live-fetch-archive';

describe('live-fetch-archive', () => {
  it('keeps every route of a snapshot, one line per route in the analysis format', () => {
    const out = splitSnapshot({ capturedAt: 100, vehicles: [
      { id: 'a', r: '504', tripId: 't1', lat: 1, lon: 2, t: 99, brg: 10, spd: 5 },
      { id: 'b', r: '29', tripId: 't2', lat: 3, lon: 4, t: null },
    ] }, () => true);
    expect([...out.keys()].sort()).toEqual(['29', '504']);
    expect(JSON.parse(out.get('504')!)).toEqual({ ts: 100, v: [['a', 't1', 1, 2, 99, 10, 5]] });
    expect(JSON.parse(out.get('29')!).v[0][4]).toBe(100);
  });
  it('can still keep a chosen list of routes', () => {
    expect([...splitSnapshot({ capturedAt: 1, vehicles: [{ id: 'a', r: '504', lat: 0, lon: 0 }, { id: 'b', r: '29', lat: 0, lon: 0 }] }, r => r === '29').keys()]).toEqual(['29']);
  });
  it('reads --days or a --from/--to range', () => {
    expect(datesFromArgs({ days: '2026-10-01,2026-10-02' })).toEqual(['2026-10-01', '2026-10-02']);
    expect(datesFromArgs({ from: '2026-09-30', to: '2026-10-02' })).toEqual(['2026-09-30', '2026-10-01', '2026-10-02']);
  });
});

describe('serviceWindowFolders', () => {
  it('covers the last N Toronto service dates: N UTC folders back plus today, cut at 6 a.m. Toronto', () => {
    const now = Date.parse('2026-10-16T09:15:00Z'); // 05:15 Toronto
    const f = serviceWindowFolders(2, now);
    expect(f.map(x => x.day)).toEqual(['2026-10-14', '2026-10-15', '2026-10-16']);
    expect(f.slice(0, 2).every(x => x.cutBefore == null)).toBe(true);
    expect(f[2].cutBefore).toBe(Date.parse('2026-10-16T10:00:00Z') / 1000); // 6 a.m. EDT (CIV-5478)
  });
  it('uses the Toronto date, not UTC, late in the evening', () => {
    expect(torontoDate(Date.parse('2026-10-16T02:00:00Z'))).toBe('2026-10-15');
    expect(serviceWindowFolders(1, Date.parse('2026-10-16T02:00:00Z')).map(x => x.day)).toEqual(['2026-10-14', '2026-10-15']);
  });
  it('finds 6 a.m. in standard time too (CIV-5478)', () => {
    expect(torontoServiceStart('2026-12-01')).toBe(Date.parse('2026-12-01T11:00:00Z') / 1000);
  });
  it('drops snapshots at or after the cut', () => {
    const snap = { capturedAt: 200, vehicles: [{ id: 'a', r: '504', lat: 0, lon: 0 }] };
    expect(splitSnapshot(snap, () => true, 200).size).toBe(0);
    expect(splitSnapshot(snap, () => true, 201).size).toBe(1);
  });
  it('gives listed routes a line for every snapshot, even with no vehicles', () => {
    const out = splitSnapshot({ capturedAt: 5, vehicles: [{ id: 'a', r: '504', lat: 0, lon: 0 }] }, r => r === '504' || r === '511', null, ['504', '511']);
    expect(JSON.parse(out.get('511')!)).toEqual({ ts: 5, v: [] });
  });
  it('reads a bare number as a service-date window', () => {
    expect(datesFromArgs({ days: '3' })).toHaveLength(4);
  });
});

describe('live-fetch-archive: what counts as fetched', () => {
  it('skips a day only on its completeness marker, never because its files are there', () => {
    // Yesterday's run left this day cut at 4 a.m. with files and no marker: it must be fetched again.
    expect(dayIsDone({ force: false, cutBefore: null, markerExists: false })).toBe(false);
    expect(dayIsDone({ force: false, cutBefore: null, markerExists: true })).toBe(true);
    // Today's folder is still filling, and --force always fetches.
    expect(dayIsDone({ force: false, cutBefore: 1_700_000_000, markerExists: true })).toBe(false);
    expect(dayIsDone({ force: true, cutBefore: null, markerExists: true })).toBe(false);
  });
  it('fails a day that lost more than the allowed share of its snapshots', () => {
    const day = (d: string, snapshots: number, failed: number) => ({ day: d, snapshots, failed, skipped: false, cut: false });
    const days = [day('2026-11-01', 1440, 0), day('2026-11-02', 1440, 28), day('2026-11-03', 1440, 29), day('2026-11-04', 0, 0)];
    expect(MAX_FAILED_SHARE).toBe(0.02);
    expect(daysOverFailedShare(days, MAX_FAILED_SHARE).map(d => d.day)).toEqual(['2026-11-03']);
  });
});

describe('fileSafe', () => {
  it('keeps safe names as they are and never lets two different names share a file', () => {
    expect(fileSafe('504')).toBe('504');
    expect(fileSafe('2026-10-14')).toBe('2026-10-14');
    expect(fileSafe('1/2')).not.toBe(fileSafe('1_2'));
    expect(fileSafe('1/2')).toMatch(/^1_2~[0-9a-f]{6}$/);
    expect(fileSafe('../x')).not.toMatch(/\.\.|\//);
  });
});
