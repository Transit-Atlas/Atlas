import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { groupedZones } from './onDemandTools';

// CIV-6644 (#1757, #1822, #1828, #1837): answers kept dropping rows the MCP returned in a second list or deep in a long one.
describe('a list answer says up front what it must cover', () => {
  it('names every group with its count, and how many of a cut group are listed', () => {
    const note = MCP_ANSWER_NOTES.mustCover([
      { count: 51, what: 'meeting every 10 min or better' },
      { count: 3, what: "left out by the map's rule" },
      { count: 13, what: 'with some trips but no regular frequency', listed: 10 },
    ]);
    expect(note).toContain('51 meeting every 10 min or better');
    expect(note).toContain("3 left out by the map's rule");
    expect(note).toContain('13 with some trips but no regular frequency (10 of them listed here)');
    expect(note).not.toMatch(/\b[a-z]+[A-Z]\w*/); // no field names in text an app repeats (plainAnswerText-5525)
  });

  it('puts zones with a last day first, ahead of the zone list', () => {
    const zone = (name: string, lastDay?: string) => ({ zone: name, service: 'On Demand', serviceHours: ['Mon-Fri 6 AM-7 PM'], ...(lastDay ? { lastDay } : {}) });
    const out = groupedZones([zone('A'), zone('B'), zone('Glenora East', '2026-12-31')]);
    const keys = Object.keys(out);
    expect(out.zonesEnding).toEqual([{ zone: 'Glenora East', lastDay: '2026-12-31' }]);
    expect(keys.indexOf('zonesEnding')).toBeLessThan(keys.indexOf('zones'));
    expect('zonesEnding' in groupedZones([zone('A')])).toBe(false);
  });
});
