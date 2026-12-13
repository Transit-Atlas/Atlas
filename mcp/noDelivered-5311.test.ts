/**
 * CIV-5311: YRT Viva Yellow's trips are all 7 stops and about 10-13 minutes, under Live's short-trip limits, so it has no
 * delivered figure; route_reliability says why instead of leaving a bare null. The limits come from shared/rules/live.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noDeliveredAnywhere } from './liveTools';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { LIVE_SHORT_TRIP_MAX_STOPS, LIVE_SHORT_TRIP_MIN_SEC } from '../shared/rules/live';

describe('no delivered figure is explained (CIV-5311)', () => {
  it('only when no part of the day, either week, has one', () => {
    expect(noDeliveredAnywhere({ amPeak: { thisWeek: { delivered: null }, lastWeek: { delivered: null } }, midday: null })).toBe(true);
    expect(noDeliveredAnywhere({ amPeak: { thisWeek: { delivered: { share: 0.99 } }, lastWeek: { delivered: null } } })).toBe(false);
    expect(noDeliveredAnywhere({})).toBe(false);
  });
  it('the note names the shared limits', () => {
    expect(MCP_ANSWER_NOTES.noDelivered).toContain(`${LIVE_SHORT_TRIP_MAX_STOPS} stops or fewer`);
    expect(MCP_ANSWER_NOTES.noDelivered).toContain(`${LIVE_SHORT_TRIP_MIN_SEC / 60} minutes`);
  });
  it('the builder reads the same limits', () => {
    const src = readFileSync(resolve(__dirname, '..', 'scripts', 'live', 'segment-delay', 'v2.ts'), 'utf8');
    expect(src).toMatch(/stopIds\.length <= LIVE_SHORT_TRIP_MAX_STOPS \|\| end - start < LIVE_SHORT_TRIP_MIN_SEC/);
  });
});
