/**
 * CIV-6349 (Ryan: "Do we need to see if this issue is bigger than just Studio"): each page opened with each shared link
 * word, in every spelling it accepts, reads the same value. The agency, period and day words, and each page's place.
 */
import { describe, expect, it } from 'vitest';
import { AGENCY_LINK, LIVE_MAP_URL, LIVE_ROUTE_URL, MAP_URL, HISTORY_AGENCY_PARAM, linkUpdate, parseLivePath, parsePageSlug, readUrlParam } from '../urlSchema';
import { parseAgencyCardParam, parseHistoryUrlState } from '../shareUrlState';
import { parseStudioPath } from '../studioAgencies';
import { AGENCY_PATH_PREFIX, AREA_PATH_PREFIX, LIVE_PATH, OLD_AGENCY_PATH_PREFIX, REGION_PATH_PREFIX } from '../rules/paths';
import { PERIOD_KEYS } from '../rules/periods';
import { DAY_TYPES } from '../rules/days';

const slug = 'miway';
const period = PERIOD_KEYS[1];

describe('shared link words on every page (CIV-6349)', () => {
  it('the agency word opens the agency on the map card, History and Studio, in either spelling', () => {
    for (const key of [AGENCY_LINK.card.key, AGENCY_LINK.page.key]) {
      const search = `?${key}=${slug}`;
      expect(parseAgencyCardParam(search)).toBe(slug);
      expect(parseHistoryUrlState(search).agency).toBe(slug);
    }
    expect(parseStudioPath('/studio', `?${HISTORY_AGENCY_PARAM}=${slug}`)?.agency).toBe(slug);
  });

  it('the period word opens the map, the Live map and the Live report on the same period, in every spelling', () => {
    for (const key of [MAP_URL.period.key, ...(MAP_URL.period.aliases ?? []), ...(LIVE_ROUTE_URL.band.aliases ?? [])]) {
      const search = `?${key}=${period}`;
      expect(readUrlParam(search, LIVE_ROUTE_URL.band)).toBe(period);
      if (key !== 'band') {
        expect(readUrlParam(search, MAP_URL.period)).toBe(period);
        expect(readUrlParam(search, LIVE_MAP_URL.band)).toBe(period);
      }
    }
  });

  it("the day word is the map's own both ways (CIV-6367: replaces the one-way weekend reading)", () => {
    for (const d of DAY_TYPES) {
      expect(readUrlParam(`?day=${d}`, LIVE_ROUTE_URL.day)).toBe(d);
      expect(readUrlParam(`?day=${d}`, MAP_URL.day)).toBe(d);
      expect(linkUpdate(LIVE_ROUTE_URL, { day: d })).toEqual({ day: d });
    }
    // All days, Live's default, is left out of the link.
    expect(linkUpdate(LIVE_ROUTE_URL, { day: 'all' })).toEqual({ day: null });
    // Links from before: weekday opens Weekday; weekend opens All days, the one view still counting both its days.
    expect(readUrlParam('?day=weekday', LIVE_ROUTE_URL.day)).toBe('Weekday');
    expect(readUrlParam('?day=weekend', LIVE_ROUTE_URL.day)).toBe('all');
  });

  it("each page's place reads from its address", () => {
    expect(parseLivePath(`${LIVE_PATH}/${slug}/101`)).toEqual({ agency: slug, route: '101' });
    for (const prefix of [AGENCY_PATH_PREFIX, AREA_PATH_PREFIX, REGION_PATH_PREFIX, OLD_AGENCY_PATH_PREFIX]) {
      expect(parsePageSlug(`${prefix}${slug}`, prefix)).toBe(slug);
      expect(parsePageSlug(`${prefix}${slug}/`, prefix)).toBe(slug);
      expect(parsePageSlug(`${prefix}${slug}/more`, prefix)).toBeNull();
      expect(parsePageSlug(prefix, prefix)).toBeNull();
    }
  });

  it('a latitude off the globe reads as absent on the map and in Studio; a longitude past 180 reads, as MapLibre wraps it (#846)', () => {
    expect(readUrlParam('?lat=43.6', MAP_URL.lat)).toBe(43.6);
    expect(readUrlParam('?lat=95', MAP_URL.lat)).toBeUndefined();
    expect(readUrlParam('?lon=-79.4', MAP_URL.lon)).toBe(-79.4);
    expect(readUrlParam('?lon=200', MAP_URL.lon)).toBe(200);
    expect(readUrlParam('?lon=abc', MAP_URL.lon)).toBeUndefined();
  });
});
