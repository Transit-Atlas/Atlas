/**
 * CIV-4526: Live's time zones come from the agency index (config/agencies), not a hand-typed list.
 */
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIVE_AGENCY_TIMEZONES, LIVE_ZONE_SLUGS } from '../livePollingConfig';
import { generateAgencyIndex, generateAgencyTimezones } from '../../scripts/agencyIndexGeneration';

const root = resolve(import.meta.dirname, '..', '..');

describe('Live time zones from the agency index (CIV-4526)', () => {
  it('give every Live agency the zone the hand-typed list gave before the change', () => {
    // The list as it stood before CIV-4526, kept only to prove the move changed nothing.
    const before: Record<string, string> = {
      burlington: 'America/Toronto', ttc: 'America/Toronto', hamilton: 'America/Toronto', kingston: 'America/Toronto',
      yrt: 'America/Toronto', drt: 'America/Toronto', brampton: 'America/Toronto', translink: 'America/Vancouver',
      spokane: 'America/Los_Angeles', stm: 'America/Montreal', sfmta: 'America/Los_Angeles', lacmta: 'America/Los_Angeles',
      edmonton: 'America/Edmonton', halifax: 'America/Halifax', mbta: 'America/New_York',
      // CIV-5313: added with the recorder, from the agency index.
      grt: 'America/Toronto', miway: 'America/Toronto',
    };
    expect(LIVE_AGENCY_TIMEZONES).toEqual(before);
  });

  it('lists every agency Live knows', () => {
    expect(Object.keys(LIVE_AGENCY_TIMEZONES).sort()).toEqual([...LIVE_ZONE_SLUGS].sort());
  });

  it('are what config/agencies generates (npm run build:agency-index)', () => {
    const { agencies } = generateAgencyIndex(resolve(root, 'config/agencies'));
    expect(readFileSync(resolve(root, 'shared/data/agency-timezones.json'), 'utf8')).toBe(generateAgencyTimezones(agencies, LIVE_ZONE_SLUGS).contents);
  });
});
