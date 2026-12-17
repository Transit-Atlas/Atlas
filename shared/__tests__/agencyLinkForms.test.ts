/**
 * CIV-6324 guard (CIV-1828, Ryan: "I opened …/studio?agency=rtd-denver and it is showing me the city of toronto"): a link's
 * agency is never dropped, in either form. Studio reads /studio/live/<agency> and /studio?agency=<agency> as the same place
 * through its one reader, and History reads ?agency= with the same key.
 */
import { describe, expect, it } from 'vitest';
import { parseStudioPath, studioAddressFor, studioPath } from '../studioAgencies';
import { parseHistoryUrlState } from '../shareUrlState';
import { HISTORY_AGENCY_PARAM, STUDIO_AGENCY_PARAM } from '../urlSchema';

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
});
