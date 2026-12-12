import { describe, expect, it } from 'vitest';
import { historyCompareFrom } from '../historyCompareTrial';
import { yearReadOlderWay } from '../historyV2Reader';

describe('History Compare dev switch (CIV-4921)', () => {
  it('is on only in a dev build with ?historyCompare=1', () => {
    expect(historyCompareFrom('?historyCompare=1', 'dev')).toBe(true);
    expect(historyCompareFrom('?historyCompare=0', 'dev')).toBe(false);
    expect(historyCompareFrom('', 'dev')).toBe(false);
    expect(historyCompareFrom(undefined, 'dev')).toBe(false);
    for (const mode of ['public', 'beta', 'preview'] as const) expect(historyCompareFrom('?historyCompare=1', mode)).toBe(false);
  });
});

describe('yearReadOlderWay (CIV-4921)', () => {
  const agency = { routes: [
    { snapshots: [{ year: 2019, olderReading: true as const, v2: {} }, { year: 2025, v2: {} }] },
    { snapshots: [{ year: 2018 }, { year: 2025, v2: {} }] },
  ] };
  it('marks a year when any of its snapshots was read the older way', () => {
    expect(yearReadOlderWay(agency, 2019)).toBe(true);
    expect(yearReadOlderWay(agency, 2018)).toBe(true);
    expect(yearReadOlderWay(agency, 2025)).toBe(false);
    expect(yearReadOlderWay(agency, 2030)).toBe(false);
  });
});
