/**
 * CIV-5492 (Atlas-Internal#1702, planner sim PS3 on TTC): route_bunching's definitions said "weekdays gives the same weeks
 * over Monday to Friday only" while the answer had no weekday block and its days line said Atlas has no weekday-only
 * figure. The day line and the weekdays definition now follow the file: weekday blocks (CIV-5237) or none.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUNCHING_DAYS, BUNCHING_DAYS_WITH_WEEKDAYS, hasWeekdays, weekdaysDefinition } from './liveTools';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe('Live day lines follow the weekday blocks the file has (CIV-5492)', () => {
  it('reads weekday blocks from any part of the day', () => {
    expect(hasWeekdays({ pmPeak: { thisWeek: {}, weekdays: { thisWeek: {}, lastWeek: null } }, midday: null })).toBe(true);
    expect(hasWeekdays({ pmPeak: { thisWeek: {} }, midday: null })).toBe(false);
    expect(hasWeekdays({})).toBe(false);
  });

  it('gives the weekdays definition only with weekday blocks', () => {
    expect(weekdaysDefinition(true)).toEqual({ weekdays: MCP_ANSWER_NOTES.weekdays });
    expect(weekdaysDefinition(false)).toEqual({});
  });

  it('the no-weekday line says so; the weekday line names the block instead of denying it', () => {
    expect(BUNCHING_DAYS).toMatch(/has no weekday-only bunching figure/);
    expect(BUNCHING_DAYS_WITH_WEEKDAYS).toMatch(/its weekdays block gives the same weeks over weekdays only/i);
    expect(BUNCHING_DAYS_WITH_WEEKDAYS).not.toMatch(/no weekday-only/i);
    expect(MCP_ANSWER_NOTES.reliabilityDays).toMatch(/Atlas has no weekday-only figure/);
    expect(MCP_ANSWER_NOTES.reliabilityDaysWithWeekdays).toMatch(/its weekdays block gives the same weeks over Monday to Friday only/);
  });

  it('route_reliability and route_bunching pick both from the file, never the weekdays definition unconditionally', () => {
    const src = readFileSync(join(import.meta.dirname, 'liveTools.ts'), 'utf8');
    expect(src).toContain('days: hasWeekdays(f.file.reliability.bands) ? MCP_ANSWER_NOTES.reliabilityDaysWithWeekdays : MCP_ANSWER_NOTES.reliabilityDays');
    expect(src).toContain('days: hasWeekdays(f.file.bunching.bands) ? BUNCHING_DAYS_WITH_WEEKDAYS : BUNCHING_DAYS');
    // Only weekdaysDefinition names the definition; neither tool adds it on its own.
    expect(src.split('weekdays: MCP_ANSWER_NOTES.weekdays').length - 1).toBe(1);
    expect(src).toContain('(on ? { weekdays: MCP_ANSWER_NOTES.weekdays } : {})');
  });
});
