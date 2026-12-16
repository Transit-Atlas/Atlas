/**
 * Atlas-Internal#1820 (CIV-5353 b3, T23): asked whether Metro Flex runs on Christmas Day, the answer gave the zone
 * hours but never said the holiday rule is the zone data's own note, or that Atlas models no holidays for fixed routes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { holidayHoursNote } from './onDemandTools';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe('a zone note naming a holiday rule is passed on as the zone data own note (#1820)', () => {
  it('the Metro Flex Christmas note carries the pass-on note', () => {
    const note = 'Metro Flex operates on a Sunday service schedule on Christmas Day';
    expect(holidayHoursNote(note)).toEqual({ hoursNoteNote: MCP_ANSWER_NOTES.zoneHolidayNote });
    expect(MCP_ANSWER_NOTES.zoneHolidayNote).toMatch(/zone data's own note/);
    expect(MCP_ANSWER_NOTES.zoneHolidayNote).toMatch(/Atlas models no holidays for fixed routes/);
  });
  it('holiday notes in other words carry it too', () => {
    expect(holidayHoursNote('Holidays follow Sunday hours.')).toEqual({ hoursNoteNote: MCP_ANSWER_NOTES.zoneHolidayNote });
    expect(holidayHoursNote("Closed Thanksgiving Day, Christmas Day and New Year's Day.")).toEqual({ hoursNoteNote: MCP_ANSWER_NOTES.zoneHolidayNote });
    expect(holidayHoursNote('No service on Canada Day.')).toEqual({ hoursNoteNote: MCP_ANSWER_NOTES.zoneHolidayNote });
    expect(holidayHoursNote('No service on statutory holidays.')).toEqual({ hoursNoteNote: MCP_ANSWER_NOTES.zoneHolidayNote });
  });
  it('a note naming no holiday, and no note, carry nothing', () => {
    expect(holidayHoursNote('Zone 3 (Oak Harbor) runs until 6 PM.')).toEqual({});
    expect(holidayHoursNote('The link runs all day, every day.')).toEqual({});
    expect(holidayHoursNote(undefined)).toEqual({});
  });
  it('zoneText sends it beside the hoursNote it came from', () => {
    const src = readFileSync(new URL('./onDemandTools.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/hoursNote: z\.hoursNote, \.\.\.holidayHoursNote\(z\.hoursNote\)/);
  });
});
