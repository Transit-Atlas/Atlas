import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { groupedZones } from './onDemandTools';
import { ON_DEMAND_ZONES_MAX } from '../shared/rules/limits';

// CIV-6644 (#1757, #1822, #1828, #1837): answers kept dropping rows the MCP returned in a second list or deep in a long one.
describe('a list answer says up front what it must cover', () => {
  it('names every group with its count', () => {
    const note = MCP_ANSWER_NOTES.mustCover([
      { count: 51, what: 'meeting every 10 min or better' },
      { count: 3, what: "left out by the map's rule" },
      { count: 13, what: 'with some trips but no regular frequency' },
    ]);
    expect(note).toContain('51 meeting every 10 min or better');
    expect(note).toContain("3 left out by the map's rule");
    expect(note).toContain('13 with some trips but no regular frequency');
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

  it('never cuts a zone with a last day from a long list, so its hours are there too (CIV-6595, Glenora West)', () => {
    // Each zone has its own hours, so none of them group.
    const zones = Array.from({ length: 30 }, (_, i) => ({ zone: `Z${i + 1}`, service: 'On Demand', serviceHours: [`Mon-Fri ${i + 1}`], ...(i === 29 ? { lastDay: '2026-12-31' } : {}) }));
    const out = groupedZones(zones);
    expect(out.zones).toHaveLength(ON_DEMAND_ZONES_MAX);
    expect(out.zones.at(-1)).toMatchObject({ zone: 'Z30', lastDay: '2026-12-31', serviceHours: ['Mon-Fri 30'] });
    expect(out.more).toContain(`${30 - ON_DEMAND_ZONES_MAX} more zones`);
    // CIV-6746: the ones past the cut are still named (Edmonton's 65 St & 106 Ave).
    for (let i = ON_DEMAND_ZONES_MAX; i < 30; i++) expect(out.more).toContain(`Z${i}`);
  });
});
