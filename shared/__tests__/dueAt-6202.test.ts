import { describe, expect, it } from 'vitest';
import { bandForHour } from '../segmentDelay';
import { dueAt } from '../stopDelay';

describe('a departure counts in the part of the day it was due (CIV-6202)', () => {
  const at = (h: number, m: number) => Date.UTC(2026, 11, 15, h, m) / 1000;
  const band = (t: number) => bandForHour(new Date(t * 1000).getUTCHours());
  it('due 8:50, left 9:10: AM peak, not midday', () => {
    expect(band(at(9, 10))).not.toBe(band(at(8, 50)));
    expect(band(dueAt(at(9, 10), 20 * 60))).toBe(band(at(8, 50)));
  });
  it('legitimate: due and left in the same part of the day stays there; an early one moves back to when it was due', () => {
    expect(band(dueAt(at(8, 5), 5 * 60))).toBe(band(at(8, 0)));
    expect(band(dueAt(at(8, 59), -60))).toBe(band(at(9, 0)));
  });
});
