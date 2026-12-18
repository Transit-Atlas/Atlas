// CIV-6037: a period re-read the map's way is not hidden by an older superseding file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { periodReading } from '../historyBuildV2Reads.js';
import type { HistoryV2Sidecar } from '../../shared/historyV2.js';

const sc = (h: number) => ({ version: 2, slug: 'x', periodKey: 'p', refDate: '20240910', routes: { A: { rep: { h } } } }) as unknown as HistoryV2Sidecar;

describe('which reading stands for a superseded period (CIV-6037)', () => {
  it('the latest superseding file stands in for the first, as before', () => {
    const sup = { sc: sc(15), mainStretch: true };
    expect(periodReading({ sc: sc(30), mainStretch: false }, sup)).toBe(sup);
    expect(periodReading({ sc: sc(30), mainStretch: true }, sup)).toBe(sup);
    const older = { sc: sc(15), mainStretch: false };
    expect(periodReading({ sc: sc(30), mainStretch: false }, older)).toBe(older);
  });

  it('an older superseding file does not hide a first file re-read the map\'s way', () => {
    const first = sc(12);
    expect(periodReading({ sc: first, mainStretch: true }, { sc: sc(30), mainStretch: false })).toEqual({ sc: first, mainStretch: true });
  });

  it('the supersede job marks what it writes as read the map\'s way', () => {
    expect(readFileSync('.github/workflows/history-supersede.yml', 'utf8')).toMatch(/backfill-history-v2\.ts[^\n]*--pin-from[^\n]*--reading-main-stretch/);
  });
});
