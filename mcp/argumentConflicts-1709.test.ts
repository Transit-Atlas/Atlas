import { describe, expect, it } from 'vitest';
import { argumentConflicts } from './argumentCheck';
import { MCP_ANSWER_NOTES } from './answerNotes';

// #1709 (CIV-5506): conflicting arguments were resolved silently; the answer now says which was not used.
describe('conflicting arguments are named in the answer (#1709)', () => {
  it('C1/C2: period now with a day says the day was used', () => {
    expect(argumentConflicts('routes_at_frequency', { period: 'now', day: 'Saturday' })).toEqual([MCP_ANSWER_NOTES.conflictNowDay('Saturday')]);
    expect(argumentConflicts('buses_needed', { period: 'now', day: 'Saturday' })).toHaveLength(1);
  });
  it('C3/C4: from_time now drops to_time, and says so', () => {
    expect(argumentConflicts('route_frequency', { from_time: 'now', to_time: '10:00' })[0]).toMatch(/^to_time was not used/);
  });
  it('C5: similar_to drops min_routes', () => expect(argumentConflicts('rank_agencies', { similar_to: 'Kingston Transit', min_routes: 500 })[0]).toMatch(/^min_routes was not used/));
  it('C6: near drops query and country', () => expect(argumentConflicts('list_agencies', { near: 'Kingston', query: 'zzzz', country: 'France' })[0]).toMatch(/^query and country were not used/));
  it('C7: a city drops country', () => expect(argumentConflicts('frequent_coverage', { city: 'Toronto', country: 'United States' })).toHaveLength(1));
  it('C9: metres without a place', () => expect(argumentConflicts('on_demand_zones', { metres: 50 })).toHaveLength(1));
  it('C11: one route drops paging', () => expect(argumentConflicts('schedule_changes', { route: '29', limit: 1 })).toHaveLength(1));
  it('arguments that agree carry nothing', () => {
    expect(argumentConflicts('routes_at_frequency', { period: 'now' })).toEqual([]);
    expect(argumentConflicts('list_agencies', { near: 'Kingston' })).toEqual([]);
    expect(argumentConflicts('route_frequency', { from_time: '07:00', to_time: '09:00' })).toEqual([]);
  });
});

// CIV-5488: list_agencies ignored km beside a name search without a word.
describe('km without near is named (CIV-5488)', () => {
  it('says km was not used, and says nothing when near is given', () => {
    expect(argumentConflicts('list_agencies', { query: 'Kingston', km: 5 })).toEqual([MCP_ANSWER_NOTES.conflictIgnored(['km'], 'km counts only from near')]);
    expect(argumentConflicts('list_agencies', { near: 'Kingston', km: 5 })).toEqual([]);
  });
});
