/**
 * Transit-Atlas/Atlas-Internal#1594 (CIV-5163): stop_now at King & Spadina east (TTC 504) had no scheduled gap, so a 13.5 min gap
 * read "even"; route_now read one stop's scheduled gap from whichever row came last (Gladstone: 17 in one answer, 10 the next).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gapWithKind } from './liveNowTools';
import { cutoffsFrom } from '../shared/liveCutoffs';

const { cutoffs } = cutoffsFrom({});

describe('live gaps are rated against the stop card (#1594)', () => {
  it('a gap with no scheduled gap at the stop has no kind unless bunched', () => {
    expect(gapWithKind(13.5 * 60, null, cutoffs)).toEqual({ minutes: 13.5 });
    expect(gapWithKind(0.8 * 60, null, cutoffs)).toEqual({ minutes: 0.8, kind: 'bunched' });
    expect(gapWithKind(13.5 * 60, 5, cutoffs)).toEqual({ minutes: 13.5, kind: 'gapped' });
    expect(gapWithKind(5 * 60, 5, cutoffs)).toEqual({ minutes: 5, kind: 'even' });
  });

  it("route_now takes each stop's scheduled gap from the stop card, as stop_now does", () => {
    const src = readFileSync(join(import.meta.dirname, 'liveNowTools.ts'), 'utf8');
    expect(src).toMatch(/data\.stopCardGapsAt\(/);
  });
});
