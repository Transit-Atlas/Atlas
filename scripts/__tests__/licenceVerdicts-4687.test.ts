import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agencyShows } from '../../shared/agencyShows';
import { REDISTRIBUTION_REASONS } from '../../shared/rules/redistribution';

// CIV-4687 (Strategy per rules-licence and CIV-4824, 2026-12-10): the read licences' verdicts stay as recorded.
const config = (slug: string) => JSON.parse(readFileSync(`config/agencies/${slug}.json`, 'utf8'));

describe('licence verdicts (CIV-4687)', () => {
  it('LA Metro and Metra carry their required credit, so the map and the MCP show it', () => {
    for (const slug of ['lacmta', 'metra']) {
      const lic = config(slug).dataLicense;
      expect(lic.attribution).toBe('required');
      expect(lic.credit?.length).toBeGreaterThan(0);
    }
    expect(config('metra').dataLicense.credit).toContain('not sponsored, affiliated, or operated by Metra');
    expect(config('metra').dataLicense.updatedLabel?.length).toBeGreaterThan(0);
  });
  it('CityBus stays on the map and off the hosted MCP, with its reason', () => {
    expect(agencyShows('citybus-lafayette', 'map', 'public')).toBe(true);
    expect(agencyShows('citybus-lafayette', 'mcp', 'public')).toBe(false);
    expect(REDISTRIBUTION_REASONS['citybus-lafayette']).toBeTruthy();
  });
  // CIV-5877 (Ryan, 2026-12-15: "The MCP is ok for scheduled data just not live"): Spokane's schedules are on the hosted MCP.
  it('Spokane is on the map and the hosted MCP, with no terms reason', () => {
    expect(agencyShows('spokane', 'map', 'public')).toBe(true);
    expect(agencyShows('spokane', 'mcp', 'public')).toBe(true);
    expect(REDISTRIBUTION_REASONS.spokane).toBeUndefined();
  });
  it('the agencies shown as-is have their terms read', () => {
    for (const slug of ['nyct-bus-manhattan', 'nyct-bus-queens', 'nyct-bus-bronx', 'nyct-bus-brooklyn', 'nyct-bus-si', 'mnr', 'mta-bus-company', 'njt', 'nice', 'knoxville']) {
      expect(config(slug).dataLicense.attribution).not.toBe('unread');
    }
  });
});
