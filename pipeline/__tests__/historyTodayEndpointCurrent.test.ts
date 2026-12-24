/**
 * The build-appended "today" endpoint has no sidecar body, but its figures are the current grade
 * (historyBuildCurrent's v2 loader), so the build marks it currentReading. Unmarked, the reader
 * classed it reread, readSameWay against a current reading was false, and a real change to today
 * (e.g. Sep 2025 every 15 to today every 30) showed no delta, no change box and a grey chart line.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildHistoryData } from '../historyBuildAgencies.js';
import { newBuildReport } from '../historyV2Build.js';
import { parseHistoryAgencyV2, readSameWay, snapshotReadingWay } from '../../shared/historyV2Reader.js';

describe('the build today endpoint reads the current way', () => {
  afterEach(() => vi.useRealTimers());

  it('stamps the endpoint currentReading in a v2 build, so it compares with a current reading', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
    const { historyData } = buildHistoryData({
      v2: true,
      buildYear: 2026,
      buildYm: 202611,
      buildReport: newBuildReport(),
      archiveRoutes: { delta: { '10': [{ periodKey: '20150901', headway: 15 }] } },
      registryBySlug: new Map([['delta', { slug: 'delta', name: 'Delta Transit', center: [-122.6, 45.5] as [number, number] }]]),
      currentHeadways: { delta: { '10': { headway: 30, routeLongName: 'Main Street', routeType: 3 } } },
      routeAliases: {},
      retiredRoutes: {},
      holidayPeriods: {},
      sidecarRoutes: { delta: { '10': [{ periodKey: '20150901', v2: { refDate: '20150901', rep: { h: 15 } } }] } },
      sidecarRefDates: {},
      sidecarSupplementalPeriods: {},
      splitOrigin: {},
      coverageBySlug: { delta: { coverageYears: [2015, 2026] } },
      tripDurationRoutes: {},
    });
    const route = historyData.find(a => a.slug === 'delta')!.routes.find(r => r.routeShortName === '10')!;
    const [first, today] = [route.snapshots[0], route.snapshots[route.snapshots.length - 1]];
    expect([today.label, today.year, today.weekdayHeadwayMin]).toEqual(['2026', 2026, 30]);
    expect(today.currentReading).toBe(true);
    expect(snapshotReadingWay(first)).toBe('current');
    expect(snapshotReadingWay(today)).toBe('current');
    expect(readSameWay(first, today)).toBe(true);
    expect(parseHistoryAgencyV2({ slug: 'delta', routes: historyData.find(a => a.slug === 'delta')!.routes }).ok).toBe(true);
  });
});
