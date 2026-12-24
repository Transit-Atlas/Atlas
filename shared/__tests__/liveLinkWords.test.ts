/**
 * CIV-6349 part B (Ryan: "Do we need to see if this issue is bigger than just Studio"): Live reads its place through
 * urlSchema's one reader, and shares the map's period word, so a map link's period opens Live on the same period.
 */
import { describe, expect, it } from 'vitest';
import { LIVE_ROUTE_URL, MAP_URL, linkUpdate, parseLivePath, readUrlParam } from '../urlSchema';
import { LIVE_PATH } from '../rules/paths';
import { PERIOD_KEYS } from '../rules/periods';
import { NOW_PERIOD } from '../nowPeriod';

const [first, , third] = PERIOD_KEYS;

describe('Live link words (CIV-6349)', () => {
  it('reads the agency and route from a Live page address', () => {
    expect(parseLivePath(`${LIVE_PATH}/ttc`)).toEqual({ agency: 'ttc', route: null });
    expect(parseLivePath(`${LIVE_PATH}/ttc/504/`)).toEqual({ agency: 'ttc', route: '504' });
    expect(parseLivePath(`${LIVE_PATH}/miway/1%20C`)).toEqual({ agency: 'miway', route: '1 C' });
    expect(parseLivePath(LIVE_PATH)).toBeNull();
    expect(parseLivePath(`${LIVE_PATH}/ttc/504/extra`)).toBeNull();
    expect(parseLivePath('/studio/live/ttc')).toBeNull();
  });

  it("shares the map's period word, reading the old spellings too", () => {
    expect(LIVE_ROUTE_URL.band.key).toBe(MAP_URL.period.key);
    for (const key of [MAP_URL.period.key, 'band', ...(MAP_URL.period.aliases ?? [])]) {
      expect(readUrlParam(`?${key}=${first}`, LIVE_ROUTE_URL.band)).toBe(first);
      expect(readUrlParam(`?${key}=${NOW_PERIOD}`, LIVE_ROUTE_URL.band)).toBe(NOW_PERIOD);
    }
    expect(readUrlParam('?p=nonsense', LIVE_ROUTE_URL.band)).toBeUndefined();
  });

  it('writes the period as p and drops the old spellings', () => {
    expect(linkUpdate(LIVE_ROUTE_URL, { band: third })).toEqual({ band: null, period: null, [MAP_URL.period.key]: third });
  });
});
