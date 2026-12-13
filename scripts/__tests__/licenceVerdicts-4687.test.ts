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
  it('CityBus and Spokane stay on the map and off the hosted MCP, each with its reason', () => {
    for (const slug of ['citybus-lafayette', 'spokane']) {
      expect(agencyShows(slug, 'map', 'public')).toBe(true);
      expect(agencyShows(slug, 'mcp', 'public')).toBe(false);
      expect(REDISTRIBUTION_REASONS[slug]).toBeTruthy();
    }
  });
  it('the agencies shown as-is have their terms read', () => {
    for (const slug of ['nyct-bus-manhattan', 'nyct-bus-queens', 'nyct-bus-bronx', 'nyct-bus-brooklyn', 'nyct-bus-si', 'mnr', 'mta-bus-company', 'njt', 'nice', 'knoxville']) {
      expect(config(slug).dataLicense.attribution).not.toBe('unread');
    }
  });
});
