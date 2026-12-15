import { describe, expect, it } from 'vitest';
import { buildDiagnosticReport, diagnosticMarkdown, gateFindings, readingFindings, tripFindings, GATE_FLAG_TITLES, type FeedReading } from '../gtfsDiagnostic.js';
import { GATE_FLAGS, type GateFlag } from '../releaseDiffRules.js';
import type { TripFlag } from '../tripFlags.js';

const plainReading: FeedReading = {
  calendarRows: 3, calendarDateRows: 0, trips: 100, tripsWithoutDirection: 0, routesWithoutDirection: 0, tripsWithoutHeadsign: 0, directionSplitsMerged: 0,
};
const gate = (flag: GateFlag['flag'], message = 'm'): GateFlag => ({ slug: 's', flag, level: 'red', message });
const trip = (rule: TripFlag['rule'], tripId: string, routeId = 'R1'): TripFlag => ({ rule, tripId, routeId, evidence: 'e' });

describe('GTFS diagnostic report (CIV-5804)', () => {
  it('titles every gate check', () => {
    for (const name of GATE_FLAGS) expect(GATE_FLAG_TITLES[name]).toBeTruthy();
  });

  it('puts date checks under reading, changes under service, and drops the no-baseline note', () => {
    const findings = gateFindings([gate('drop'), gate('placeholder-expiry'), gate('added')]);
    expect(findings.map(f => [f.check, f.section])).toEqual([['drop', 'service-changes'], ['placeholder-expiry', 'reading']]);
  });

  it('notes each reading step Atlas had to take', () => {
    expect(readingFindings(plainReading)).toEqual([]);
    const checks = readingFindings({ ...plainReading, calendarRows: 0, calendarDateRows: 40, tripsWithoutDirection: 7, routesWithoutDirection: 2, tripsWithoutHeadsign: 5, directionSplitsMerged: 1 }).map(f => f.check);
    expect(checks).toEqual(['calendar-from-dates', 'directions-rebuilt', 'headsigns-filled', 'direction-splits-merged']);
    expect(readingFindings({ ...plainReading, calendarRows: 0 }).map(f => f.check)).toEqual(['calendar-missing']);
  });

  it('keeps only the trip warnings the validator does not repeat', () => {
    const out = tripFindings([trip('speed-too-fast', 'a'), trip('times-backwards', 'b'), trip('time-of-day-isolated', 'c'), trip('time-of-day-isolated', 'd', 'R2')]);
    expect(out).toHaveLength(1);
    expect(out[0].check).toBe('time-of-day-isolated');
    expect(out[0].detail).toMatch(/^2 trips on 2 routes/);
  });

  it('words findings as changes to confirm, never errors or pass/fail', () => {
    const report = buildDiagnosticReport({
      newFile: 'new.zip', baselineFile: 'old.zip', slug: null, todayYmd: '20261214',
      gateFlags: [gate('drop'), gate('drop', 'second')], reading: plainReading, tripFlags: [],
    });
    expect(report.counts).toEqual({ drop: 2 });
    const md = diagnosticMarkdown(report);
    expect(md).toContain('change to confirm');
    expect(md).not.toMatch(/\b(error|errors|pass|fail|failed|red|yellow)\b/i);
  });

  it('leaves the service section out when there is no baseline and nothing in it', () => {
    const md = diagnosticMarkdown(buildDiagnosticReport({ newFile: 'n.zip', baselineFile: null, slug: null, todayYmd: '20261214', gateFlags: [], reading: plainReading, tripFlags: [] }));
    expect(md).not.toContain('What service would change');
    expect(md).toContain('no baseline');
  });
});
