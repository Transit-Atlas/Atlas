/**
 * CIV-6324 guard (CIV-1828, Ryan: "I opened …/studio?agency=rtd-denver and it is showing me the city of toronto"): a link's
 * agency is never dropped, in either form. Studio reads /studio/live/<agency> and /studio?agency=<agency> as the same place
 * through its one reader, and History reads ?agency= with the same key.
 */
import { describe, expect, it } from 'vitest';
import { parseStudioPath, studioAddressFor, studioPath, studioQueryAfterLegacy } from '../studioAgencies';
import { parseAgencyCardParam, parseHistoryUrlState } from '../shareUrlState';
import { HISTORY_AGENCY_PARAM, STUDIO_AGENCY_PARAM } from '../urlSchema';
import { AGENCY_CARD_PARAM } from '../rules/paths';

const q = (slug: string, extra = '') => `?${STUDIO_AGENCY_PARAM}=${slug}${extra}`;

describe('agency links keep their agency in both forms (CIV-6324)', () => {
  it('Studio and History share one agency key', () => {
    expect(STUDIO_AGENCY_PARAM).toBe(HISTORY_AGENCY_PARAM);
  });

  for (const slug of ['miway', 'rtd-denver', 'brampton']) {
    it(`Studio reads ${slug} from the path and from ?agency=`, () => {
      expect(parseStudioPath(`/studio/live/${slug}`)?.agency).toBe(slug);
      expect(parseStudioPath('/studio', q(slug))?.agency).toBe(slug);
      expect(parseStudioPath('/studio/', q(slug, '&lat=43.6&lon=-79.4&z=11'))?.agency).toBe(slug);
    });

    it(`Studio replaces /studio?agency=${slug} with the page picked for it, as its path`, () => {
      expect(studioAddressFor('/studio', q(slug), null)).toBeUndefined();
      const live = studioAddressFor('/studio', q(slug), 'live');
      expect(live).toEqual({ page: 'live', agency: slug, route: null });
      expect(studioPath(live!)).toBe(`/studio/live/${slug}`);
      expect(studioAddressFor('/studio', q(slug), 'fleet')).toEqual({ page: 'fleet', agency: slug, route: null });
    });

    it(`History reads ${slug} from ?agency=`, () => {
      expect(parseHistoryUrlState(`?${HISTORY_AGENCY_PARAM}=${slug}`).agency).toBe(slug);
    });
  }

  it('keeps a named page, the address page, a route and a closed panel as they were', () => {
    expect(studioAddressFor('/studio', q('ttc', '&page=fleet&route=504'), 'live')).toEqual({ page: 'fleet', agency: 'ttc', route: '504' });
    expect(studioAddressFor('/studio/schedules', q('ttc'), 'live')).toEqual({ page: 'schedules', agency: 'ttc', route: null });
    expect(studioAddressFor('/studio', q('ttc', '&panel=closed'), 'live')).toEqual({ page: null, agency: 'ttc', route: null });
    expect(studioAddressFor('/studio', q('miway', '&route=101'), 'live')).toEqual({ page: 'live', agency: 'miway', route: '101' });
  });

  it('leaves addresses without the old keys alone', () => {
    expect(studioAddressFor('/studio/live/miway', '?lat=43.6', 'live')).toBeNull();
    expect(studioAddressFor('/studio', '', 'live')).toBeNull();
    expect(parseStudioPath('/studio', '?lat=43.6')).toEqual({ page: null, agency: null, route: null });
  });

  // CIV-6349: the agency word is one word on the map and in History, each page's own spelling first.
  for (const slug of ['miway', 'rtd-denver']) {
    it(`the map's agency card and History read ${slug} written either way`, () => {
      for (const key of [AGENCY_CARD_PARAM, HISTORY_AGENCY_PARAM]) {
        expect(parseAgencyCardParam(`?${key}=${slug}`)).toBe(slug);
        expect(parseHistoryUrlState(`?${key}=${slug}`).agency).toBe(slug);
      }
    });
  }

  it("each page's own spelling wins when a link has both", () => {
    const both = `?${AGENCY_CARD_PARAM}=ttc&${HISTORY_AGENCY_PARAM}=miway`;
    expect(parseAgencyCardParam(both)).toBe('ttc');
    expect(parseHistoryUrlState(both).agency).toBe('miway');
    expect(parseAgencyCardParam(`?${HISTORY_AGENCY_PARAM}=Not A Slug`)).toBeNull();
  });

  it("Studio keeps the map's route card (?route=agency::id) when an old address becomes its path (CIV-6349)", () => {
    expect(studioAddressFor('/studio', q('ttc', '&route=ttc::504'), 'live')).toEqual({ page: 'live', agency: 'ttc', route: null });
    expect(studioQueryAfterLegacy(q('ttc', '&route=ttc::504&lat=43.6'))).toBe('route=ttc%3A%3A504&lat=43.6');
    expect(studioQueryAfterLegacy(q('ttc', '&page=live&route=504&lat=43.6'))).toBe('lat=43.6');
  });
});
