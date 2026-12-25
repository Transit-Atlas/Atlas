/** CIV-7530: a schedule line ends at its direction's last bus, though that bus's stretch has no first time saved (its first leaves before the day's hours). Rows from release-my307ee9. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cardPeriodFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';

const rows = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/last-bus-7530.json'), 'utf8')) as Record<string, RouteRows['rows']>;
const line = (route: string, period: 'amPeak' | 'pmPeak' | 'evening' | 'late' | 'overnight') => cardPeriodFor({ rows: rows[route] }, period, undefined, id => id);

describe("a direction's last bus", () => {
  it('CTA 28 weekday evening: buses run past 11 PM, though the branch from Union Station ends at 7:02', () => {
    const { schedule } = line('cta28', 'evening');
    expect(schedule).toContain('to Olive-Harvey College: Every 14 min from 7 PM to 11 PM');
    expect(schedule).not.toContain('7:02 PM');
  });
  it('CTA 6 weekday late: to its 1:30 AM bus, not to 2 AM, and the stop is named', () => {
    const { schedule, cardLines } = line('cta6', 'late');
    expect(schedule).toContain('to 79th Street & Lake Shore Drive: Every 16 min from 11 PM to 1:30 AM');
    expect(cardLines[0].readAt).toBe('1658');
  });
  it('CTA 9 overnight: runs all night, so its day ending at 4:52 AM is no last bus', () => {
    expect(line('cta9', 'overnight').schedule).toBe('Every 31 min from 2 AM to 6 AM');
  });
  it('CTA 21 on Sunday: from its first bus at 6:12 AM, though a branch has one at 12:20 AM and then none until 9:02', () => {
    expect(line('cta21Sunday', 'amPeak').schedule).toContain('to 25th Street & Michigan: Every 20 min from 6:12 AM to 9 AM');
  });
  it('the same where the branch\'s own day starts later in the route\'s first hour (made up from CTA 21: 6:12 and 6:40)', () => {
    // The same stretch on the Pulaski branch's own row, given a bus in the 6 o'clock hour.
    const made = rows.cta21Sunday.map(r => (r.headsign !== 'Cermak & Pulaski' ? r : JSON.parse(JSON.stringify(r), (_k, v) => (v?.span?.last != null && v.span.first == null ? { ...v, departuresByHour: { 6: 1, ...v.departuresByHour } } : v)))) as RouteRows['rows'];
    expect(JSON.stringify(made)).not.toBe(JSON.stringify(rows.cta21Sunday));
    expect(cardPeriodFor({ rows: made }, 'amPeak', undefined, id => id).schedule).toContain('to 25th Street & Michigan: Every 20 min from 6:12 AM to 9 AM');
  });
  it('a last just before midnight may be only where the file\'s day ends (Staten Island Ferry, made from CTA 6): no end is given', () => {
    const at = (last: number) => JSON.parse(JSON.stringify(rows.cta6), (_k, v) => (v && typeof v === 'object' && v.last === 1530 ? { ...v, last } : v)) as RouteRows['rows'];
    const late = (last: number) => cardPeriodFor({ rows: at(last) }, 'late', undefined, id => id).schedule;
    expect(late(1435)).toContain('to 79th Street & Lake Shore Drive: Every 16 min from 11 PM to 2 AM');
    expect(late(1450)).toContain('to 79th Street & Lake Shore Drive: Every 16 min from 11 PM to 12:10 AM');
  });
  it('nor is a branch\'s earlier last the end then (MiWay 14, last at 11:25 PM, read "to 6:23 PM"; made from CTA 28)', () => {
    const made = JSON.parse(JSON.stringify(rows.cta28), (_k, v) => (v && typeof v === 'object' && v.last > 1440 && v.first == null ? { ...v, last: 1405 } : v)) as RouteRows['rows'];
    expect(JSON.stringify(made)).not.toBe(JSON.stringify(rows.cta28));
    expect(cardPeriodFor({ rows: made }, 'evening', undefined, id => id).schedule).toContain('to Olive-Harvey College: Every 14 min from 7 PM to 11 PM');
  });
  it('SEPTA 52 on Saturday: past a branch\'s last bus at 6:47 PM', () => {
    expect(line('septa52Saturday', 'pmPeak').schedule).toBe('Every 10 min from 3 PM to 7 PM');
  });
});
