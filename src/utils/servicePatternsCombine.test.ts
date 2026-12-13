import { describe, expect, it } from 'vitest';
import { SPARKLINE_HOURS } from '../../shared/config';
import { addTripsToWait, hourlyCombinedWait } from '../../shared/combinedService';
import { minutesPerTrip } from '../../shared/hourWait';

// CIV-4257: the route chart's hourly combining moved from hand-written sums in servicePatterns.ts to the shared helpers.
// The old arithmetic, kept here word for word, must give exactly the same numbers for every hour.
type Seg = { label: string; headway: number };

function oldHour(trips: Array<[string, number]>): { segs: Seg[]; wait: number | null } {
  const segs: Seg[] = [];
  for (const [label, n] of trips) {
    if (!n) continue;
    const same = segs.find(seg => seg.label === label);
    if (same) same.headway = 60 / (60 / same.headway + n);
    else segs.push({ label, headway: 60 / n });
  }
  const total = segs.reduce((n, seg) => n + 60 / seg.headway, 0);
  return { segs, wait: total > 0 ? 60 / total : null };
}

function newHour(trips: Array<[string, number]>): { segs: Seg[]; wait: number | null } {
  const segs: Seg[] = [];
  for (const [label, n] of trips) {
    if (!n) continue;
    const same = segs.find(seg => seg.label === label);
    if (same) same.headway = addTripsToWait(same.headway, n);
    else segs.push({ label, headway: minutesPerTrip(n) });
  }
  return { segs, wait: hourlyCombinedWait(segs.map(seg => seg.headway)) };
}

describe('route chart hourly combining (CIV-4257)', () => {
  it('matches the old arithmetic exactly, every hour, for many pattern mixes', () => {
    const counts = [0, 1, 2, 3, 4, 5, 6, 7, 9, 11, 12, 13, 17, 20, 30, 45, 60];
    let checked = 0;
    for (const h of SPARKLINE_HOURS) {
      for (const a of counts) for (const b of counts) for (const c of [0, 1, 3, 7]) {
        // Two patterns share a label (the same card row) and a third runs beside them; order varies with the hour.
        const trips: Array<[string, number]> = h % 2
          ? [['to A', a], ['to B', b], ['to A', c]]
          : [['to B', b], ['to A', c], ['to A', a]];
        const before = oldHour(trips);
        const after = newHour(trips);
        expect(after.wait).toBe(before.wait);
        expect(after.segs).toEqual(before.segs);
        for (let i = 0; i < before.segs.length; i++) expect(after.segs[i].headway).toBe(before.segs[i].headway);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(SPARKLINE_HOURS.length * 1000);
  });

  it('gives null when nothing runs', () => {
    expect(hourlyCombinedWait([])).toBeNull();
  });
});
