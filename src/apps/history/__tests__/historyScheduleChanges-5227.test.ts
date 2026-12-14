import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withScheduleChanges } from '../../../../shared/historyScheduleChanges';
import { changeSummary, routeHistorySnapshots, withUsableSnapshots } from '../historySnapshots';
import type { RouteHistoryEntry, RouteSnapshot } from '../types';

// CIV-5227 (Ryan: "thought MCP History and History on web were supposed to be essentially the same thing"): the History
// page lists a route's schedule-change readings as the MCP's route_history does, through the one shared reader.
const snap = (label: string, year: number, refDate: string, min: number): RouteSnapshot =>
  ({ label, year, weekdayHeadwayMin: min, headwayByPeriod: { am_peak: min, midday: min, pm_peak: min, evening: min, late: null }, v2: { refDate } }) as RouteSnapshot;
const route: RouteHistoryEntry = {
  routeShortName: '1', routeName: 'Harvard - Nubian',
  snapshots: [snap('Oct 2022', 2022, '20221005', 30), snap('Sep 2023', 2023, '20230906', 10), snap('Sep 2024', 2024, '20240904', 8)],
  scheduleChanges: [snap('Dec 2023', 2023, '20231206', 9), snap('Feb 2023', 2023, '20230208', 11), snap('Mar 2024', 2024, '20240320', 8)],
};

describe('History reads schedule changes as the MCP does (CIV-5227)', () => {
  it('lists every reading, a year\'s in date order, in the order the MCP\'s reader gives', () => {
    const { oldestFirst } = routeHistorySnapshots(route);
    expect(oldestFirst.map(s => s.label)).toEqual(['Oct 2022', 'Feb 2023', 'Sep 2023', 'Dec 2023', 'Mar 2024', 'Sep 2024']);
    expect(oldestFirst).toEqual(withScheduleChanges(route));
  });

  it('keeps the schedule changes when it drops unusable readings, and the summary spans them', () => {
    const agency = withUsableSnapshots({ slug: 'mbta', name: 'MBTA', routes: [route] } as never);
    expect(agency.routes[0].scheduleChanges).toHaveLength(3);
    expect(changeSummary(route, 'midday')?.subtext).toBe('Oct 2022 to Sep 2024');
  });

  it('a route with no schedule changes reads exactly as before', () => {
    const plain = { ...route, scheduleChanges: undefined };
    expect(routeHistorySnapshots(plain).oldestFirst.map(s => s.label)).toEqual(['Oct 2022', 'Sep 2023', 'Sep 2024']);
  });

  it('only the shared reader reads scheduleChanges: no page or tool sorts or merges them itself', () => {
    const root = process.cwd();
    const files: string[] = [];
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'node_modules') walk(p); } else if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) files.push(p); } };
    for (const d of ['src', 'mcp', 'shared']) walk(resolve(root, d));
    const readers = files.filter(f => /\.scheduleChanges\b/.test(readFileSync(f, 'utf8'))).map(f => f.slice(root.length + 1)).sort();
    // historySnapshots only passes them through the usable filter; withScheduleChanges is the one merge.
    expect(readers).toEqual(['shared/historyScheduleChanges.ts', 'src/apps/history/historySnapshots.ts']);
  });
});
