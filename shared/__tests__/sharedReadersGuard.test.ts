import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localServiceStart } from '../liveAgencyConfig';

// One reader each: an agency's local clock time is read through localParts
// (shared/liveVehicleDelay.ts), its service day through serviceDayOf and
// serviceDateAtLocal, and a Live stop name through tidyStopName
// (shared/liveStopName.ts). A private Intl clock, a private service-date
// rule or a direct nameCase(..., 'liveStop') anywhere else is a copy.
const root = join(__dirname, '../..');
const source = (path: string): string => readFileSync(join(root, path), 'utf8');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name === '__fixtures__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx|mts)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

describe('one local clock, one service day, one tidy stop name', () => {
  it('localServiceStart keeps the instants the quarter-hour scan gave, on clock-change days too', () => {
    expect(localServiceStart('2026-03-08', 'America/Toronto', 6)).toBe(1772964000);
    expect(localServiceStart('2026-11-01', 'America/Toronto', 6)).toBe(1793530800);
    expect(localServiceStart('2026-06-15', 'America/Toronto', 6)).toBe(1781517600);
    // The repeated 1 AM on fall-back day reads as its first pass.
    expect(localServiceStart('2026-11-01', 'America/Toronto', 1)).toBe(1793509200);
    expect(localServiceStart('2026-03-08', 'America/St_Johns', 6)).toBe(1772958600);
  });

  it('localServiceStart still refuses an hour the clocks skip and a day that is not a date', () => {
    expect(() => localServiceStart('2026-03-08', 'America/Toronto', 2)).toThrow('no 2:00 in America/Toronto on 2026-03-08');
    expect(() => localServiceStart('2026-02-31', 'America/Toronto', 6)).toThrow('no 6:00 in America/Toronto on 2026-02-31');
  });

  it('no private Intl clock in the files that read an agency time through localParts, localDate or localHour', () => {
    for (const path of [
      'shared/liveNetworkByHour.ts',
      'mcp/liveNowTools.ts',
      'src/apps/live/components/LiveRoutePerformance.tsx',
      'scripts/live/segment-delay/setup.ts',
      'scripts/records/weeklyRollup.ts',
      'shared/nowPeriod.ts',
    ]) {
      expect(source(path), path).not.toMatch(/Intl\.DateTimeFormat/);
    }
    expect(source('mcp/nowClock.ts')).not.toMatch(/weekday: 'short'/);
    // CIV-6368: the shared agency clock is liveAgencyConfig's localDate/localHour (copies-5); localParts is built on it.
    expect(source('mcp/nowClock.ts')).toContain('localDate(');
    expect(source('shared/liveNetworkByHour.ts')).toContain('localDate(');
    expect(source('shared/liveVehicleDelay.ts')).toMatch(/localParts[\s\S]*localDate\(ms, timeZone\)/);
  });

  it('the Studio Live watch reads its service date through serviceDateAtLocal', () => {
    expect(source('scripts/studioLiveWatch.ts')).toContain('serviceDateAtLocal(');
    expect(source('scripts/studioLiveWatch.ts')).not.toContain('localHour(ms, timeZone) < endHour');
    expect(source('shared/liveNetworkByHour.ts')).toContain('serviceDayOf(');
  });

  it('no direct liveStop casing outside tidyStopName', () => {
    const hits = ['src', 'shared'].flatMap(d => sources(join(root, d)))
      .filter(p => relative(root, p) !== 'shared/liveStopName.ts')
      .filter(p => /nameCase\([^)]*['"]liveStop['"]/.test(readFileSync(p, 'utf8')))
      .map(p => relative(root, p));
    expect(hits).toEqual([]);
    expect(/nameCase\([^)]*['"]liveStop['"]/.test(source('shared/liveStopName.ts'))).toBe(true);
  });
});
